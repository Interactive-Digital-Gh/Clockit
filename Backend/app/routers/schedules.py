"""Edit a dated week or an effective-dated rotation from either schedule editor."""
import hashlib
import json
from datetime import date, datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_admin
from ..models import ADMIN_ROLES, Employee, Profile, StaffWorkDay
from ..schemas import PatternChange, ScheduleDay, ScheduleWeek, WeekChanges
from ..services.public_holidays import GHANA_PUBLIC_HOLIDAYS
from ..services.report_locations import work_days_in_range
from ..services.traffic import staff_on_day
from ..services.work_schedule import pattern_for_employee, pattern_on, scheduled_mode, with_pattern
from .traffic import TrafficAccess, company_scope

router = APIRouter(prefix="/schedules", tags=["schedules"])


def schedule_access(traffic_workspace: bool = False, profile: Profile = Depends(get_current_admin),
                    db: Session = Depends(get_db)):
    if not traffic_workspace and profile.role in ADMIN_ROLES:
        return None
    return company_scope(profile, db)


def roster_employee(db, employee_id, access, *, lock=False):
    query = select(Employee).where(Employee.id == employee_id)
    if access is not None:
        query = query.where(Employee.is_active, Employee.agency_id.in_(access.ids))
    employee = db.scalar(query.with_for_update() if lock else query)
    if employee is None:
        raise HTTPException(404, "Employee not found on this roster.")
    return employee


def schedule_version(employee):
    return hashlib.sha256(json.dumps(employee.work_schedule, sort_keys=True).encode()).hexdigest()


def check_version(employee, expected):
    if schedule_version(employee) != expected:
        raise HTTPException(409, "The recurring schedule changed. Reopen the editor to see the latest plan.")


def week_end(week):
    if week.weekday() != 0:
        raise HTTPException(422, "Choose a Monday as the start of the week.")
    return week + timedelta(days=6)


@router.get("/{employee_id}/week/{week}", response_model=ScheduleWeek)
def read_week(employee_id: UUID, week: date, response: Response, access: TrafficAccess | None = Depends(schedule_access),
              db: Session = Depends(get_db)):
    end = week_end(week)
    employee = roster_employee(db, employee_id, access)
    coverage = access.coverage if access else None
    first = max(week, coverage.start_date) if coverage else week
    last = min(end, coverage.end_date) if coverage else end
    if first > last:
        raise HTTPException(403, "Choose a week within your planning handover.")
    assignments = work_days_in_range(db, [employee_id], first, last)
    days = []
    for offset in range((last - first).days + 1):
        day = first + timedelta(days=offset)
        if access and not staff_on_day(employee, day):
            continue
        entry = assignments.get((employee_id, day))
        days.append(ScheduleDay(day=day, regular=scheduled_mode(employee.work_schedule, day),
                                public_holiday=GHANA_PUBLIC_HOLIDAYS.get(day),
                                assignment=entry.planned_location if entry else None,
                                detail=entry.assignment_detail if entry else None,
                                revision=entry.revision if entry else 0))
    if not days:
        raise HTTPException(404, "Employee is outside the roster for this week.")
    response.headers["Cache-Control"] = "private, no-store"
    active = pattern_on(employee.work_schedule, end) if not coverage else None
    pattern = {k: v for k, v in active.items() if k != "previous"} if active else None
    return ScheduleWeek(days=days, pattern=pattern, can_repeat=not coverage, version=schedule_version(employee))


@router.patch("/{employee_id}/week/{week}", status_code=204)
def save_week(employee_id: UUID, week: date, body: WeekChanges, access: TrafficAccess | None = Depends(schedule_access),
              profile: Profile = Depends(get_current_admin), db: Session = Depends(get_db)):
    end = week_end(week)
    employee = roster_employee(db, employee_id, access, lock=True)
    check_version(employee, body.version)
    if len({change.day for change in body.days}) != len(body.days):
        raise HTTPException(422, "Each date can be changed only once.")
    entries = work_days_in_range(db, [employee_id], week, end)
    for change in body.days:
        if not week <= change.day <= end:
            raise HTTPException(422, "Choose a date in the selected week.")
        if access:
            access.check_range(change.day, change.day)
            if not staff_on_day(employee, change.day):
                raise HTTPException(404, "Employee is outside the roster for this date.")
        entry = entries.get((employee_id, change.day))
        if change.revision != (entry.revision if entry else 0):
            raise HTTPException(409, "A work day changed. Reopen the editor to see the latest plan.")
    for change in body.days:
        entry = entries.get((employee_id, change.day))
        if entry is None:
            entry = StaffWorkDay(employee_id=employee_id, day=change.day)
            db.add(entry)
        entry.planned_location = change.location
        entry.assignment_detail = None
        entry.revision = change.revision + 1
        entry.updated_by = profile.id
        entry.updated_at = datetime.now(timezone.utc)
    db.commit()


@router.put("/{employee_id}/pattern", status_code=204)
def save_pattern(employee_id: UUID, body: PatternChange, access: TrafficAccess | None = Depends(schedule_access),
                 db: Session = Depends(get_db)):
    if access and access.coverage:
        raise HTTPException(403, "Your handover covers dated assignments only.")
    if access and body.pattern is None:
        raise HTTPException(403, "Only HR or an administrator can remove the recurring schedule.")
    employee = roster_employee(db, employee_id, access, lock=True)
    if access and body.pattern and not staff_on_day(employee, body.pattern.starts_on):
        raise HTTPException(404, "Employee is outside the roster on the start date.")
    check_version(employee, body.version)
    employee.work_schedule = with_pattern(employee.work_schedule, pattern_for_employee(employee, body.pattern)) if body.pattern else None
    db.commit()

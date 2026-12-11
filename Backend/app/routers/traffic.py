"""Clock-in reconciliation and dated staffing assignments for HR work planning."""
from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from ..database import get_db
from ..deps import get_current_admin
from ..models import Agency, AttendanceRecord, Employee, Profile, ROLE_HR, StaffWorkDay, TrafficDelegation
from ..schemas import (
    StaffWorkDayOut, StaffWorkDayUpdate, TrafficCoverage, TrafficDay,
    TrafficDelegationCreate, TrafficDelegationOut, TrafficEmployee, TrafficReportEmployee,
    TrafficReportSummary,
)
from ..services import traffic
from ..services.agency_logos import logo_response
from ..services.attendance import today
from ..services.report_email import build_report, render_csv, render_pdf
from ..services.report_locations import location_check, planned_location, recorded_location, work_days_in_range
from ..services.work_schedule import pattern_on

router = APIRouter(prefix="/traffic", tags=["work planning"])


@dataclass(frozen=True)
class TrafficAccess:
    ids: tuple[UUID, ...]
    coverage: TrafficCoverage | None

    def check_range(self, start: date, end: date) -> None:
        if self.coverage and (start < self.coverage.start_date or end > self.coverage.end_date):
            raise HTTPException(403, "Choose dates within your planning handover.")


def company_scope(profile: Profile = Depends(get_current_admin), db: Session = Depends(get_db)) -> TrafficAccess:
    coverage = traffic.active_coverage(db, profile)
    if profile.role != ROLE_HR and coverage is None:
        raise HTTPException(403, "You do not have access to Interactive Digital work planning.")
    return TrafficAccess(traffic.agency_ids(db), coverage)


def planning_owner(profile: Profile = Depends(get_current_admin)) -> Profile:
    if profile.role != ROLE_HR:
        raise HTTPException(403, "Only HR staff can manage handovers.")
    return profile


def delegation_output(delegation: TrafficDelegation, staff: Profile) -> TrafficDelegationOut:
    return TrafficDelegationOut(
        id=delegation.id, staff_email=staff.email, staff_name=staff.full_name,
        start_date=delegation.start_date, end_date=delegation.end_date,
    )


@router.get("/delegations", response_model=list[TrafficDelegationOut])
def list_delegations(owner: Profile = Depends(planning_owner), db: Session = Depends(get_db)):
    rows = db.execute(
        select(TrafficDelegation, Profile).join(Profile, Profile.id == TrafficDelegation.delegate_id)
        .where(
            TrafficDelegation.owner_id == owner.id,
            TrafficDelegation.revoked_at.is_(None),
            TrafficDelegation.end_date >= today(),
        )
        .order_by(TrafficDelegation.start_date)
    )
    return [delegation_output(delegation, staff) for delegation, staff in rows]


@router.post("/delegations", response_model=TrafficDelegationOut, status_code=201)
def delegate_traffic(
    body: TrafficDelegationCreate,
    owner: Profile = Depends(planning_owner),
    db: Session = Depends(get_db),
):
    if body.start_date < today():
        raise HTTPException(422, "Choose a start date today or later.")
    ids = traffic.agency_ids(db)
    profiles = db.scalars(select(Profile).where(
        func.lower(func.trim(Profile.email)) == body.staff_email.strip().lower(),
    ).limit(2)).all()
    staff = profiles[0] if len(profiles) == 1 else None
    if staff is None or staff.id == owner.id or staff.role == ROLE_HR or not traffic.is_eligible_delegate(db, staff, ids):
        raise HTTPException(422, "Choose an active ID staff member with their own Clockit account.")

    # Serialize handover creation with other handovers and role changes.
    locked_owner = db.scalar(select(Profile.id).where(
        Profile.id == owner.id, Profile.role == ROLE_HR
    ).with_for_update())
    if locked_owner is None:
        raise HTTPException(403, "Only HR staff can manage handovers.")
    existing = db.scalar(select(TrafficDelegation.id).where(
        TrafficDelegation.owner_id == owner.id,
        TrafficDelegation.revoked_at.is_(None),
        TrafficDelegation.start_date <= body.end_date,
        TrafficDelegation.end_date >= body.start_date,
    ).limit(1))
    if existing:
        raise HTTPException(409, "You already have a handover covering some of these dates.")

    delegation = TrafficDelegation(
        owner_id=owner.id, delegate_id=staff.id, start_date=body.start_date, end_date=body.end_date,
    )
    db.add(delegation)
    db.flush()
    response = delegation_output(delegation, staff)
    db.commit()
    return response


@router.delete("/delegations/{delegation_id}", status_code=204)
def revoke_delegation(
    delegation_id: UUID,
    owner: Profile = Depends(planning_owner),
    db: Session = Depends(get_db),
):
    delegation = db.scalar(select(TrafficDelegation).where(
        TrafficDelegation.id == delegation_id, TrafficDelegation.owner_id == owner.id,
    ).with_for_update())
    if delegation is None:
        raise HTTPException(404, "Planning handover not found.")
    if delegation.revoked_at is None:
        delegation.revoked_at = datetime.now(timezone.utc)
        db.commit()


@router.get("/logo", response_class=Response)
def traffic_logo(access: TrafficAccess = Depends(company_scope), db: Session = Depends(get_db)):
    ids = access.ids
    branded = set(db.scalars(select(Agency.id).where(Agency.id.in_(ids), Agency.logo_version.is_not(None))))
    agency_id = next((agency_id for agency_id in ids if agency_id in branded), None)
    png = db.scalar(select(Agency.logo_png).where(Agency.id == agency_id)) if agency_id else None
    return logo_response(png)


@router.get("/day", response_model=TrafficDay)
def traffic_day(day: date, response: Response, access: TrafficAccess = Depends(company_scope),
                db: Session = Depends(get_db)):
    access.check_range(day, day)
    ids = access.ids
    response.headers["Cache-Control"] = "private, no-store"
    staff = db.scalars(select(Employee).options(joinedload(Employee.agency)).where(
        Employee.agency_id.in_(ids), Employee.is_active
    ).order_by(Employee.name, Employee.id)).all()
    attendance = db.scalars(select(AttendanceRecord).options(selectinload(AttendanceRecord.sessions)).where(
        AttendanceRecord.date == day, traffic.record_filter(ids)
    )).all()
    by_employee = {item.employee_id: item for item in attendance}
    work_days = work_days_in_range(db, [employee.id for employee in staff], day, day)
    rows = []
    for employee in staff:
        if not traffic.staff_on_day(employee, day):
            continue
        work_day = work_days.get((employee.id, day))
        record = by_employee.get(employee.id)
        mode, planned = planned_location(employee, day, work_day)
        actual = recorded_location(record)
        reconciled = work_day.reconciled_location if work_day else None
        pattern = pattern_on(employee.work_schedule, day)
        repeat_label = None
        if pattern:
            count = len(pattern["weeks"])
            repeat_label = ("Monthly" if pattern.get("pattern") == "monthly" else
                            "Weekly" if count == 1 else f"Every {count} weeks")
        rows.append(TrafficEmployee(
            id=employee.id, name=employee.name, agency=employee.agency.name,
            planned=planned, repeat_label=repeat_label,
            location=actual,
            schedule_check=location_check(mode, actual, day, reconciled=reconciled),
            clock_in=record.clock_in_time if record else None,
            clock_out=record.clock_out_time if record else None,
            status=record.status if record else None,
            work_location_note=record.work_location_note if record else None,
            work_location_note_required=record.work_location_note_required if record else False,
            work_day=StaffWorkDayOut.model_validate(work_day) if work_day else StaffWorkDayOut(),
        ))
    return TrafficDay(day=day, employees=rows)


@router.put("/day/{day}/employees/{employee_id}", response_model=StaffWorkDayOut)
def save_work_day(
    day: date,
    employee_id: UUID,
    body: StaffWorkDayUpdate,
    access: TrafficAccess = Depends(company_scope),
    profile: Profile = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    access.check_range(day, day)
    # Lock the employee to serialize first saves, updates and agency transfers.
    employee = db.scalar(select(Employee).where(
        Employee.id == employee_id, Employee.agency_id.in_(access.ids), Employee.is_active
    ).with_for_update())
    if employee is None or not traffic.staff_on_day(employee, day):
        raise HTTPException(404, "Employee is outside the planning roster for this date.")
    if body.reconciled_location and day > today():
        raise HTTPException(422, "Future attendance cannot be reconciled.")

    work_day = db.get(StaffWorkDay, (employee_id, day))
    if body.revision != (work_day.revision if work_day else 0):
        raise HTTPException(409, "This work day changed. Refresh the roster before editing again.")
    if work_day is None:
        work_day = StaffWorkDay(employee_id=employee_id, day=day)
        db.add(work_day)
    for field, value in body.model_dump(exclude={"revision"}).items():
        setattr(work_day, field, value)
    work_day.revision = body.revision + 1
    work_day.updated_by = profile.id
    work_day.updated_at = datetime.now(timezone.utc)
    result = StaffWorkDayOut.model_validate(work_day)
    db.commit()
    return result


def report_scope(
    date_from: date, date_to: date, access: TrafficAccess = Depends(company_scope),
) -> TrafficAccess:
    if not 0 <= (date_to - date_from).days < 366:
        raise HTTPException(422, "Choose a date range of 1 to 366 days.")
    access.check_range(date_from, date_to)
    return access


@router.get("/report/summary", response_model=TrafficReportSummary)
def traffic_report_summary(
    date_from: date, date_to: date, response: Response,
    access: TrafficAccess = Depends(report_scope), db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "private, no-store"
    report = build_report(db, date_from, date_to, agency_ids=access.ids, compare_previous=False)
    employees = [
        TrafficReportEmployee(
            name=employee.name, agency=employee.agency, on_time=employee.early,
            late=employee.late_total, missing_days=report.absent_days(employee),
            total_hours=employee.total_hours,
        )
        for employee in report.employees
    ]
    return TrafficReportSummary(
        clock_ins=report.total_records,
        late_arrivals=report.late_count,
        missing_days=sum(employee.missing_days for employee in employees),
        reconciled_days=sum(bool(row["reconciled"]) for row in report.locations),
        employees=employees,
    )


@router.get("/report")
def traffic_report(date_from: date, date_to: date, format: Literal["pdf", "csv"],
                   access: TrafficAccess = Depends(report_scope), db: Session = Depends(get_db)):
    report = build_report(
        db, date_from, date_to, agency_ids=access.ids, compare_previous=access.coverage is None,
    )
    content = render_pdf(report) if format == "pdf" else render_csv(report)
    filename = f"ID-Work-Planning-{date_from}-{date_to}.{format}"
    return Response(content, media_type="application/pdf" if format == "pdf" else "text/csv",
                    headers={"Cache-Control": "private, no-store",
                             "Content-Disposition": f'attachment; filename="{filename}"'})

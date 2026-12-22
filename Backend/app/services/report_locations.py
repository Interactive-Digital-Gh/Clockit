"""Date-specific planned vs recorded work locations, including missing clock-ins."""
from datetime import timedelta

from sqlalchemy import select

from ..models import StaffWorkDay
from .public_holidays import GHANA_PUBLIC_HOLIDAYS
from .work_schedule import scheduled_mode
from .attendance import today
from .traffic import staff_on_day

LOCATION_LABELS = {
    "office": "Office",
    "home": "Working from home",
    "off_site": "Off-site",
    "client_program": "Client program",
    "off": "Off duty",
}
PLAN_LABELS = {**LOCATION_LABELS, "remote": "Remote", None: "Not set"}
NOTE = 'Dated assignments take priority over public holidays and recurring schedules. Remote / unverified means no office verification. Reconciliations appear in Schedule check.'


def work_days_in_range(db, employee_ids, start, end):
    if not employee_ids:
        return {}
    days = db.scalars(select(StaffWorkDay).where(
        StaffWorkDay.employee_id.in_(employee_ids),
        StaffWorkDay.day.between(start, end),
    ))
    return {(row.employee_id, row.day): row for row in days}


def planned_location(employee, day, work_day):
    if work_day and work_day.planned_location:
        mode = work_day.planned_location
        label = PLAN_LABELS[mode]
        if work_day.assignment_detail:
            label = f"{label} ({work_day.assignment_detail})"
        return mode, label
    if holiday := GHANA_PUBLIC_HOLIDAYS.get(day):
        return "off", f"Public holiday: {holiday}"
    mode = scheduled_mode(employee.work_schedule, day)
    return mode, PLAN_LABELS[mode]


def recorded_location(record):
    if record is None:
        return 'No clock-in'
    sessions = getattr(record, 'sessions', None) or [record]
    verified = [s.location_verified for s in sessions]
    if all(verified):
        return 'On-site'
    if any(verified):
        return 'Mixed on-site / unverified'
    return 'Remote / unverified'


def location_check(plan, actual, day, *, reconciled=None):
    if reconciled:
        return f"Reconciled: {LOCATION_LABELS[reconciled]}"
    if actual == 'No clock-in':
        if day > today():
            return 'Not yet due'
        return 'Not scheduled' if plan == 'off' else 'Schedule not set' if plan is None else 'No clock-in'
    if plan == 'office' and actual == 'Remote / unverified':
        return 'Office expected; unverified'
    if plan in ('remote', 'home', 'off_site', 'client_program') and actual != 'Remote / unverified':
        return f'{PLAN_LABELS[plan]} planned; on-site recorded'
    return 'Off-duty clock-in' if plan == 'off' else 'Schedule not set' if plan is None else 'Recorded'


def build_location_rows(employees, records, start, end, *, work_days=None, respect_assignment_start=False):
    roster = {str(e.id): e for e in employees}
    indexed = {}
    for r in records:
        indexed[(str(r.employee_id), r.date)] = r
        if str(r.employee_id) not in roster and r.employee:
            roster[str(r.employee_id)] = r.employee
    rows = []
    work_days = work_days or {}
    day = start
    while day <= end:
        for key, employee in sorted(roster.items(), key=lambda item: item[1].name.lower()):
            if respect_assignment_start and not staff_on_day(employee, day):
                continue
            record = indexed.get((key, day))
            end_of_placement = getattr(employee, "temporary_access_ends_on", None)
            placement_start = getattr(employee, "date_join", None) if end_of_placement or getattr(employee, "ritevizor_linked", False) else None
            if record is None and ((placement_start and day < placement_start) or (end_of_placement and day > end_of_placement)):
                continue
            work_day = work_days.get((employee.id, day))
            mode, planned = planned_location(employee, day, work_day)
            actual = recorded_location(record)
            reconciled = work_day.reconciled_location if work_day else None
            check = location_check(mode, actual, day, reconciled=reconciled)
            rows.append(dict(
                date=day.isoformat(), employee_id=key, name=employee.name, email=employee.email or '',
                agency=employee.agency.name if employee.agency else '', planned=planned, actual=actual,
                check=check, planned_mode=mode, reconciled=reconciled,
            ))
        day += timedelta(days=1)
    return rows

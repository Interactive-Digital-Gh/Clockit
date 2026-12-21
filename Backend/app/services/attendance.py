"""Attendance business logic — the single source of truth for clock rules.

These decisions used to live in the mobile client (config/attendance.ts,
attendanceService.ts) where they were trusted and spoofable. They now run
server-side.
"""

from datetime import date, datetime, timezone
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Agency, AttendanceRecord, AttendanceSession, Employee, Profile

settings = get_settings()


class WorkLocationNoteRequired(ValueError):
    pass


class ClockInEmployeeUnavailable(ValueError):
    pass


class ClockInConflict(ValueError):
    pass


class InvalidClockInTime(ValueError):
    pass


def today() -> date:
    return datetime.now(timezone.utc).date()


def find_agency_by_email_domain(db: Session, email: str) -> Agency | None:
    """Match a new sign-up's email domain against each active agency's
    configured `email_domains` (e.g. HQ -> ["interactivedigital.com"]) so
    self-registration can default to the right office instead of leaving
    the employee unassigned — which silently disables GPS/subnet clock-in
    verification for them (classify_location never runs without an agency)."""
    domain = email.split("@")[-1].lower()
    agencies = db.scalars(select(Agency).where(Agency.is_active.is_(True))).all()
    for agency in agencies:
        if domain in [d.lower() for d in (agency.email_domains or [])]:
            return agency
    return None


def get_default_agency(db: Session) -> Agency | None:
    """Fallback agency for self-registration when no email domain matches
    (e.g. a non-standard company email variant) — every employee is
    Interactive Digital, so default to HQ rather than leaving them
    unassigned and silently disabling clock-in location verification."""
    return db.scalar(select(Agency).where(Agency.agency_code == "ID-HQ"))


def is_late(clock_in: datetime) -> bool:
    """True if clock-in is past shift start + grace (local wall-clock of the ts)."""
    cutoff = clock_in.replace(
        hour=settings.shift_start_hour,
        minute=settings.shift_start_minute + settings.shift_grace_minutes,
        second=0,
        microsecond=0,
    )
    return clock_in > cutoff


def get_or_create_employee_for_profile(db: Session, profile: Profile) -> Employee:
    """Resolve a dashboard Profile to its linked Employee row (same match
    order as the read-only /attendance/my lookup), self-registering one if
    this is the profile's first time clocking in — mirrors _login_employee's
    self-registration in routers/auth.py."""
    if profile.temporary_employee_id is not None:
        return db.get(Employee, profile.temporary_employee_id)
    emp = None
    if profile.google_sub:
        emp = db.scalar(select(Employee).where(Employee.google_sub == profile.google_sub))
    if emp is None:
        emp = db.scalar(select(Employee).where(func.lower(Employee.email) == profile.email.lower()))
        if emp is not None and profile.google_sub:
            emp.google_sub = profile.google_sub
    if emp is None:
        agency = find_agency_by_email_domain(db, profile.email) or get_default_agency(db)
        emp = Employee(
            name=profile.full_name or profile.email.split("@")[0],
            email=profile.email,
            google_sub=profile.google_sub,
            agency_id=agency.id if agency else None,
            is_active=True,
        )
        db.add(emp)
    db.commit()
    db.refresh(emp)
    return emp


def get_today_record(db: Session, employee_id, *, day: date | None = None, for_update: bool = False) -> AttendanceRecord | None:
    query = select(AttendanceRecord).where(
        AttendanceRecord.employee_id == employee_id,
        AttendanceRecord.date == (day or today()),
    )
    return db.scalar(query.with_for_update() if for_update else query)


def get_open_session(db: Session, attendance_record_id) -> AttendanceSession | None:
    return db.scalar(
        select(AttendanceSession).where(
            AttendanceSession.attendance_record_id == attendance_record_id,
            AttendanceSession.clock_out_time.is_(None),
        )
    )


def clock_in(
    db: Session,
    employee_id: UUID,
    *,
    location_verified: bool = False,
    verification_source: str = "off_site",
    public_ip: str | None = None,
    local_ip: str | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    verification_method: str = "manual",
    clocked_in_by: str | None = None,
    clock_in_reason: str | None = None,
    clock_in_time: datetime | None = None,
) -> AttendanceRecord:
    """Open a session on today's record, creating the record on the first visit.

    Self clock-ins return any existing open session. Assisted clock-ins raise
    a conflict when the employee already has an open session.
    """
    # Serialize first clock-ins too, when there is no attendance row to lock.
    employee = db.get(Employee, employee_id, populate_existing=True, with_for_update={"key_share": True})
    assisted = clocked_in_by is not None
    if employee is None or (assisted and not employee.is_active):
        raise ClockInEmployeeUnavailable("Active employee not found.")

    now = datetime.now(timezone.utc)
    day = now.date()
    arrival = now
    if clock_in_time is not None:
        if not assisted or clock_in_time.utcoffset() is None:
            raise InvalidClockInTime("A reported arrival time requires an assisted clock-in and a time zone.")
        arrival = clock_in_time.astimezone(timezone.utc)
        if arrival.date() != day:
            raise InvalidClockInTime("Choose a clock-in time for today in Ghana (GMT).")
        if arrival > now:
            raise InvalidClockInTime("The clock-in time cannot be in the future.")

    record = get_today_record(db, employee_id, day=day, for_update=True)
    if record is not None and get_open_session(db, record.id) is not None:
        if assisted:
            raise ClockInConflict("This employee is already clocked in.")
        return record
    # An open-ended session cannot start inside a gap between two visits.
    # The locked daily summary holds the latest clock-out in UTC.
    if record is not None and clock_in_time is not None:
        last_out = record.clock_out_time
        if last_out is not None and last_out.tzinfo is None:
            last_out = last_out.replace(tzinfo=timezone.utc)
        if last_out is None or arrival < last_out:
            raise ClockInConflict("Choose a time at or after the employee’s last clock-out today.")

    note_required = not location_verified and employee.work_mode_on(day) == "office"
    clock_in_details = dict(
        clock_in_time=arrival,
        verification_method=verification_method,
        location_verified=location_verified,
        verification_source=verification_source,
        clock_in_public_ip=public_ip,
        clock_in_local_ip=local_ip,
        clock_in_latitude=latitude,
        clock_in_longitude=longitude,
    )
    if record is None:
        record = AttendanceRecord(
            employee_id=employee_id,
            date=day,
            status="late" if is_late(arrival) else "present",
            work_location_note_required=note_required,
            **clock_in_details,
        )
        db.add(record)
        db.flush()  # assign record.id for the session FK
    else:
        record.clock_out_time = None  # back on-site
        if note_required:
            record.work_location_note_required = True
    db.add(
        AttendanceSession(
            attendance_record_id=record.id,
            clocked_in_by=clocked_in_by,
            clock_in_reason=clock_in_reason,
            **clock_in_details,
        )
    )
    db.commit()
    db.refresh(record)
    return record


def clock_out(db: Session, employee_id) -> AttendanceRecord:
    """Closes today's open session and recomputes total_hours across all of
    today's sessions. Raises if nothing is currently open."""
    record = get_today_record(db, employee_id, for_update=True)
    if record is None:
        raise ValueError("No open clock-in found for today.")

    sessions = db.scalars(
        select(AttendanceSession)
        .where(AttendanceSession.attendance_record_id == record.id)
        .order_by(AttendanceSession.clock_in_time)
    ).all()
    open_session = next((s for s in sessions if s.clock_out_time is None), None)
    if open_session is None:
        raise ValueError("No open clock-in found for today.")
    if record.work_location_note_required and not record.work_location_note:
        raise WorkLocationNoteRequired("Save a work location note before clocking out.")

    now = datetime.now(timezone.utc)
    open_session.clock_out_time = now
    record.total_hours = round(
        sum(
            (s.clock_out_time - s.clock_in_time).total_seconds()
            for s in sessions
            if s.clock_out_time is not None
        )
        / 3600,
        2,
    )
    record.clock_out_time = now
    db.commit()
    db.refresh(record)
    return record

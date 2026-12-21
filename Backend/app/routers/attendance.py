"""Attendance endpoints.

Employee (mobile): clock in/out, own today's record, own history.
Admin (dashboard): browse/filter all records and the live feed.
"""

import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session, joinedload, selectinload

import secrets

from sqlalchemy import func

from ..config import get_settings
from ..database import get_db
from ..deps import Principal, get_current_admin, get_current_employee, get_principal, require_roles
from ..models import (
    ADMIN_ROLES,
    ROLE_FRONT_DESK,
    ROLE_HR,
    VIEW_ALL_ROLES,
    AttendanceQr,
    AttendanceQrSettings,
    AttendanceRecord,
    Employee,
    Profile,
)
from ..schemas import (
    AttendanceOut,
    AttendanceQrOut,
    AttendanceQrSettingsOut,
    AttendanceQrSettingsUpdate,
    AttendanceWithEmployee,
    ClockInRequest,
    EmployeeClockInRequest,
    LateReasonUpdate,
    PersonalSchedule,
    WorkLocationNoteUpdate,
)
from ..services import attendance as svc
from ..services.network import classify_location, get_client_ip
from ..services.public_holidays import GHANA_PUBLIC_HOLIDAYS

router = APIRouter(prefix="/attendance", tags=["attendance"])
settings = get_settings()


def _mint_qr_token() -> str:
    """A rotating clock-in link, validated by the server on QR clock-in."""
    return f"{settings.app_url}/scan?t={secrets.token_urlsafe(9)}"


# --- Employee (mobile) ------------------------------------------------------
@router.get("/me/today", response_model=AttendanceOut | None)
def my_today(db: Session = Depends(get_db), emp: Employee = Depends(get_current_employee)):
    return svc.get_today_record(db, emp.id)


@router.get("/me/history", response_model=list[AttendanceOut])
def my_history(
    db: Session = Depends(get_db),
    emp: Employee = Depends(get_current_employee),
    limit: int = Query(30, ge=1, le=365),
):
    stmt = (
        select(AttendanceRecord)
        .options(selectinload(AttendanceRecord.sessions))
        .where(AttendanceRecord.employee_id == emp.id)
        .order_by(AttendanceRecord.date.desc())
        .limit(limit)
    )
    return db.scalars(stmt).all()


@router.post("/clock-in", response_model=AttendanceOut)
def clock_in(
    body: ClockInRequest,
    request: Request,
    db: Session = Depends(get_db),
    emp: Employee = Depends(get_current_employee),
):
    # Never blocks — classify where the clock-in happened for the admins.
    public_ip = get_client_ip(request)
    agency = emp.agency
    network_config = agency.network_config if agency else None
    verified, source = classify_location(
        public_ip,
        body.local_ip,
        network_config,
        agency_latitude=float(agency.latitude) if agency and agency.latitude is not None else None,
        agency_longitude=float(agency.longitude) if agency and agency.longitude is not None else None,
        agency_radius_m=agency.geofence_radius_m if agency else None,
        device_latitude=body.latitude,
        device_longitude=body.longitude,
    )
    if body.qr_token is not None:
        live = _current_qr_autorotate(db)
        if not secrets.compare_digest(body.qr_token.encode(), live.token.encode()):
            raise HTTPException(status.HTTP_409_CONFLICT, "This QR code has expired. Please scan the current code at the front desk.")
        verified, source = True, "office_qr"
    return svc.clock_in(
        db,
        emp.id,
        verification_method="qr" if body.qr_token is not None else "manual",
        location_verified=verified,
        verification_source=source,
        public_ip=public_ip,
        local_ip=body.local_ip,
        latitude=body.latitude,
        longitude=body.longitude,
    )


@router.post("/clock-out", response_model=AttendanceOut)
def clock_out(db: Session = Depends(get_db), emp: Employee = Depends(get_current_employee)):
    return _clock_out(db, emp.id)


def _clock_out(db: Session, employee_id: uuid.UUID) -> AttendanceRecord:
    try:
        return svc.clock_out(db, employee_id)
    except svc.WorkLocationNoteRequired as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc


# --- Attendance QR token ----------------------------------------------------
def _current_qr(db: Session) -> AttendanceQr:
    qr = db.scalar(select(AttendanceQr).order_by(AttendanceQr.created_at.desc()).limit(1))
    if qr is None:  # pre-seed safety net; migration 0004 seeds the first row
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No attendance QR token configured")
    return qr


def _get_qr_settings(db: Session) -> AttendanceQrSettings:
    qr_settings = db.scalar(select(AttendanceQrSettings).limit(1))
    if qr_settings is None:  # pre-seed safety net; migration 0009 seeds the singleton row
        qr_settings = AttendanceQrSettings()
        db.add(qr_settings)
        db.commit()
        db.refresh(qr_settings)
    return qr_settings


def _current_qr_autorotate(db: Session) -> AttendanceQr:
    """Rotate the active token once its configured lifetime has elapsed."""
    qr_settings = db.scalar(select(AttendanceQrSettings).with_for_update()) or _get_qr_settings(db)
    qr = _current_qr(db)
    elapsed = datetime.now(timezone.utc) - qr.created_at
    if elapsed >= timedelta(seconds=qr_settings.rotation_seconds):
        qr = AttendanceQr(token=_mint_qr_token(), rotated_by="auto")
        db.add(qr)
        db.commit()
        db.refresh(qr)
    return qr


def _qr_response(db: Session, qr: AttendanceQr) -> AttendanceQrOut:
    result = AttendanceQrOut.model_validate(qr)
    interval = _get_qr_settings(db).rotation_seconds
    age = (datetime.now(timezone.utc) - qr.created_at).total_seconds()
    result.expires_in_seconds = max(0, interval - age)
    return result


@router.get("/qr", response_model=AttendanceQrOut)
def get_qr(db: Session = Depends(get_db), _=Depends(require_roles(*ADMIN_ROLES))):
    """The active QR token, for the dashboard's QR management page."""
    return _qr_response(db, _current_qr_autorotate(db))


@router.post("/qr/rotate", response_model=AttendanceQrOut)
def rotate_qr(db: Session = Depends(get_db), admin: Profile = Depends(require_roles(*ADMIN_ROLES))):
    """Mint a new QR token, immediately invalidating the previous one.
    Old tokens are kept as rows for the audit trail. This also resets the
    auto-rotation timer, since it's based on the newest row's created_at."""
    qr = AttendanceQr(token=_mint_qr_token(), rotated_by=admin.email)
    db.add(qr)
    db.commit()
    db.refresh(qr)
    return _qr_response(db, qr)


@router.get("/qr/current", response_model=AttendanceQrOut)
def get_qr_current(db: Session = Depends(get_db), _=Depends(get_principal)):
    """Current QR for signed-in clients; clock-in validates submitted codes."""
    return _qr_response(db, _current_qr_autorotate(db))


@router.get("/qr/display", response_model=AttendanceQrOut)
def get_qr_display(db: Session = Depends(get_db)):
    """The active QR token, with no auth requirement at all. Meant for a
    front-desk kiosk screen that never logs in — it returns exactly what's
    already physically visible on that screen, so there's nothing extra
    exposed by making the read itself public (mirrors /qr/current, which
    already only requires *some* signed-in principal rather than an admin)."""
    return _qr_response(db, _current_qr_autorotate(db))


@router.get("/qr/settings", response_model=AttendanceQrSettingsOut)
def get_qr_settings(db: Session = Depends(get_db), _=Depends(require_roles(*ADMIN_ROLES))):
    return _get_qr_settings(db)


@router.patch("/qr/settings", response_model=AttendanceQrSettingsOut)
def update_qr_settings(
    body: AttendanceQrSettingsUpdate,
    db: Session = Depends(get_db),
    admin: Profile = Depends(require_roles(*ADMIN_ROLES)),
):
    qr_settings = _get_qr_settings(db)
    qr_settings.rotation_seconds = body.rotation_seconds
    qr_settings.updated_by = admin.email
    qr_settings.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(qr_settings)
    return qr_settings


# --- Personal (dashboard, any role) ----------------------------------------
def profile_employee(db: Session, prof: Profile):
    if prof.temporary_employee_id is not None:
        return db.get(Employee, prof.temporary_employee_id)
    emp = None
    if prof.google_sub:
        emp = db.scalar(select(Employee).where(Employee.google_sub == prof.google_sub))
    if emp is None:
        emp = db.scalar(select(Employee).where(func.lower(Employee.email) == prof.email.lower()))
    return emp


@router.get("/my/schedule", response_model=PersonalSchedule)
def my_schedule(db: Session = Depends(get_db), prof: Profile = Depends(get_current_admin)):
    emp = profile_employee(db, prof)
    return PersonalSchedule(
        work_schedule=emp.work_schedule if emp else None,
        assignments=emp.assignments if emp else {},
        agency=emp.agency.name if emp and emp.agency else None,
        public_holidays=dict(GHANA_PUBLIC_HOLIDAYS),
    )


@router.get("/my", response_model=list[AttendanceOut])
def my_attendance_as_profile(
    db: Session = Depends(get_db),
    prof: Profile = Depends(get_current_admin),
    limit: int = Query(60, ge=1, le=365),
):
    """The signed-in dashboard user's own history."""
    emp = profile_employee(db, prof)
    if emp is None:
        return []
    stmt = (
        select(AttendanceRecord)
        .options(selectinload(AttendanceRecord.sessions))
        .where(AttendanceRecord.employee_id == emp.id)
        .order_by(AttendanceRecord.date.desc())
        .limit(limit)
    )
    return db.scalars(stmt).all()


@router.get("/my/today", response_model=AttendanceOut | None)
def my_today_as_profile(db: Session = Depends(get_db), prof: Profile = Depends(get_current_admin)):
    emp = svc.get_or_create_employee_for_profile(db, prof)
    return svc.get_today_record(db, emp.id)


@router.post("/my/clock-in", response_model=AttendanceOut)
def my_clock_in_as_profile(
    body: ClockInRequest,
    request: Request,
    db: Session = Depends(get_db),
    prof: Profile = Depends(get_current_admin),
):
    """Dashboard-side clock-in for any signed-in Profile — same rules and
    verification as the mobile endpoint, just resolved from a Profile
    instead of an Employee token."""
    emp = svc.get_or_create_employee_for_profile(db, prof)
    public_ip = get_client_ip(request)
    agency = emp.agency
    network_config = agency.network_config if agency else None
    verified, source = classify_location(
        public_ip,
        body.local_ip,
        network_config,
        agency_latitude=float(agency.latitude) if agency and agency.latitude is not None else None,
        agency_longitude=float(agency.longitude) if agency and agency.longitude is not None else None,
        agency_radius_m=agency.geofence_radius_m if agency else None,
        device_latitude=body.latitude,
        device_longitude=body.longitude,
    )
    if body.qr_token is not None:
        live = _current_qr_autorotate(db)
        if not secrets.compare_digest(body.qr_token.encode(), live.token.encode()):
            raise HTTPException(status.HTTP_409_CONFLICT, "This QR code has expired. Please scan the current code at the front desk.")
        verified, source = True, "office_qr"
    return svc.clock_in(
        db,
        emp.id,
        verification_method="qr" if body.qr_token is not None else "manual",
        location_verified=verified,
        verification_source=source,
        public_ip=public_ip,
        local_ip=body.local_ip,
        latitude=body.latitude,
        longitude=body.longitude,
    )


@router.post("/my/clock-out", response_model=AttendanceOut)
def my_clock_out_as_profile(db: Session = Depends(get_db), prof: Profile = Depends(get_current_admin)):
    emp = svc.get_or_create_employee_for_profile(db, prof)
    return _clock_out(db, emp.id)


@router.put("/my/{record_id}/late-reason", status_code=status.HTTP_204_NO_CONTENT)
def save_my_late_reason(
    record_id: uuid.UUID,
    body: LateReasonUpdate,
    db: Session = Depends(get_db),
    prof: Profile = Depends(get_current_admin),
):
    emp = profile_employee(db, prof)
    if emp is None or db.scalar(
        update(AttendanceRecord)
        .where(AttendanceRecord.id == record_id, AttendanceRecord.employee_id == emp.id,
               AttendanceRecord.status == "late")
        .values(late_reason=body.reason)
        .returning(AttendanceRecord.id)
    ) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Late attendance record not found.")
    db.commit()


@router.put("/records/{record_id}/work-location-note", status_code=status.HTTP_204_NO_CONTENT)
def save_work_location_note(
    record_id: uuid.UUID,
    body: WorkLocationNoteUpdate,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    employee = principal.employee
    if principal.profile is not None:
        employee = profile_employee(db, principal.profile)
    if employee is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attendance record not found.")
    record = db.scalar(
        select(AttendanceRecord)
        .where(AttendanceRecord.id == record_id, AttendanceRecord.employee_id == employee.id)
        .with_for_update()
    )
    if record is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attendance record not found.")
    if record.work_location_note_required and not body.note:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter a work location note for this attendance day.")
    record.work_location_note = body.note or None
    db.commit()


# --- Admin (dashboard) ------------------------------------------------------
@router.post("/employees/clock-in", response_model=AttendanceOut, status_code=status.HTTP_201_CREATED)
def clock_in_employee(
    body: EmployeeClockInRequest,
    db: Session = Depends(get_db),
    actor: Profile = Depends(require_roles(ROLE_HR, ROLE_FRONT_DESK)),
):
    source = "front_desk_assisted" if actor.role == ROLE_FRONT_DESK else "hr_assisted"
    try:
        return svc.clock_in(
            db,
            body.employee_id,
            verification_method=source,
            verification_source=source,
            clocked_in_by=actor.email,
            clock_in_reason=body.reason,
            clock_in_time=body.clock_in_time,
        )
    except svc.ClockInEmployeeUnavailable as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    except svc.InvalidClockInTime as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    except svc.ClockInConflict as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc


@router.get("", response_model=list[AttendanceWithEmployee])
def list_attendance(
    db: Session = Depends(get_db),
    _=Depends(require_roles(*VIEW_ALL_ROLES)),
    date_from: date | None = None,
    date_to: date | None = None,
    on_date: date | None = None,
    employee_id: uuid.UUID | None = None,
    agency_id: uuid.UUID | None = None,
    status_filter: str | None = Query(None, alias="status"),
    limit: int = Query(1000, ge=1, le=10000),
):
    stmt = (
        select(AttendanceRecord)
        .options(
            joinedload(AttendanceRecord.employee).joinedload(Employee.agency),
            selectinload(AttendanceRecord.sessions),
        )
        .order_by(AttendanceRecord.clock_in_time.desc())
    )
    if on_date is not None:
        stmt = stmt.where(AttendanceRecord.date == on_date)
    if date_from is not None:
        stmt = stmt.where(AttendanceRecord.date >= date_from)
    if date_to is not None:
        stmt = stmt.where(AttendanceRecord.date <= date_to)
    if employee_id is not None:
        stmt = stmt.where(AttendanceRecord.employee_id == employee_id)
    if status_filter is not None:
        stmt = stmt.where(AttendanceRecord.status == status_filter)
    if agency_id is not None:
        stmt = stmt.join(Employee).where(Employee.agency_id == agency_id)
    return db.scalars(stmt.limit(limit)).all()

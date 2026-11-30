"""Data scope for Interactive Digital's Traffic workspace."""

from datetime import date
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Agency, AttendanceRecord, Employee, Profile, ROLE_TRAFFIC, TrafficDelegation
from ..schemas import TrafficCoverage
from .attendance import today

TRAFFIC_EMAIL = "traffic@interactivedigital.com.gh"


def agency_ids(db: Session) -> tuple[UUID, ...]:
    """Use only the configured agency IDs. A partial mapping cannot grant access."""
    configured = get_settings().id_traffic_agency_ids
    ids = tuple(db.scalars(select(Agency.id).where(Agency.id.in_(configured), Agency.is_active)))
    if ids and set(ids) == set(configured):
        return configured
    raise HTTPException(409, "Tech must verify the Interactive Digital agency mapping.")


def record_filter(ids: tuple[UUID, ...]):
    return AttendanceRecord.employee.has(and_(
        Employee.agency_id.in_(ids),
        or_(Employee.agency_assigned_at.is_(None),
            AttendanceRecord.clock_in_time >= Employee.agency_assigned_at),
    ))


def staff_on_day(employee: Employee, day: date) -> bool:
    return (
        (employee.agency_assigned_at is None or day >= employee.agency_assigned_at.date())
        and (employee.date_join is None or day >= employee.date_join)
    )


def is_eligible_delegate(db: Session, profile: Profile, ids: tuple[UUID, ...]) -> bool:
    employee = None
    if profile.google_sub:
        employee = db.scalar(select(Employee).where(Employee.google_sub == profile.google_sub))
    if employee is None:
        matches = db.scalars(select(Employee).where(
            func.lower(func.trim(Employee.email)) == profile.email.strip().lower(),
        ).limit(2)).all()
        if len(matches) != 1:
            return False
        employee = matches[0]
        if profile.google_sub and employee.google_sub and employee.google_sub != profile.google_sub:
            return False
    return bool(employee.is_active and employee.agency_id in ids and employee.agency.is_active)


def active_coverage(db: Session, profile: Profile) -> TrafficCoverage | None:
    if profile.role == ROLE_TRAFFIC:
        return None
    now = today()
    first, last = db.execute(
        select(func.min(TrafficDelegation.start_date), func.max(TrafficDelegation.end_date))
        .join(Profile, Profile.id == TrafficDelegation.owner_id)
        .where(
            TrafficDelegation.delegate_id == profile.id,
            TrafficDelegation.revoked_at.is_(None),
            TrafficDelegation.start_date <= now,
            TrafficDelegation.end_date >= now,
            Profile.role == ROLE_TRAFFIC,
        )
    ).one()
    if first is None or not is_eligible_delegate(db, profile, get_settings().id_traffic_agency_ids):
        return None
    # All these ranges include today, so their union is continuous.
    return TrafficCoverage(start_date=first, end_date=last)


def email_has_traffic_role(db: Session, email: str) -> bool:
    profile_id = db.scalar(
        select(Profile.id)
        .where(func.lower(Profile.email) == email.lower(), Profile.role == ROLE_TRAFFIC)
        .limit(1)
    )
    return profile_id is not None

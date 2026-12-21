"""Dashboard user (profile) management. Restricted to user-manager roles."""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import get_current_admin, require_roles
from ..models import ROLE_EMPLOYEE, ROLE_HR, USER_MANAGER_ROLES, Profile, TrafficDelegation
from ..schemas import MyProfileOut, ProfileOut, ProfileRoleUpdate, SetPasswordRequest
from ..security import hash_password
from ..services.public_holidays import GHANA_PUBLIC_HOLIDAYS
from ..services.traffic import TRAFFIC_EMAIL, active_coverage

router = APIRouter(prefix="/profiles", tags=["profiles"])


@router.get("", response_model=list[ProfileOut])
def list_profiles(db: Session = Depends(get_db), _=Depends(require_roles(*USER_MANAGER_ROLES))):
    return db.scalars(select(Profile).order_by(Profile.created_at)).all()


@router.patch("/{profile_id}/role", response_model=ProfileOut)
def update_role(
    profile_id: uuid.UUID,
    body: ProfileRoleUpdate,
    db: Session = Depends(get_db),
    admin: Profile = Depends(require_roles(*USER_MANAGER_ROLES)),
):
    if profile_id == admin.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You cannot change your own role.")
    prof = db.get(Profile, profile_id, with_for_update=True)
    if not prof:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Profile not found")
    if prof.is_temporary_staff and body.role != ROLE_EMPLOYEE:
        raise HTTPException(422, "Temporary accounts can only use the Staff role.")
    if prof.email.casefold() == TRAFFIC_EMAIL and body.role != ROLE_EMPLOYEE:
        raise HTTPException(422, "This shared mailbox can only use the Staff role.")
    if prof.role == ROLE_HR and body.role != ROLE_HR:
        db.execute(update(TrafficDelegation).where(
            TrafficDelegation.owner_id == prof.id, TrafficDelegation.revoked_at.is_(None),
        ).values(revoked_at=datetime.now(timezone.utc)))
    prof.role = body.role
    db.commit()
    db.refresh(prof)
    return prof


@router.patch("/{profile_id}/password", status_code=status.HTTP_204_NO_CONTENT)
def set_password(
    profile_id: uuid.UUID,
    body: SetPasswordRequest,
    db: Session = Depends(get_db),
    _admin: Profile = Depends(require_roles(*USER_MANAGER_ROLES)),
):
    """Set or reset a profile's password login — independent of Google.
    Unlike role changes, setting your own password is allowed."""
    prof = db.get(Profile, profile_id)
    if not prof:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Profile not found")
    if prof.is_temporary_staff:
        raise HTTPException(409, "Temporary staff manage their own passwords.")
    prof.password_hash = hash_password(body.password)
    db.commit()


@router.get("/me", response_model=MyProfileOut)
def my_profile(admin: Profile = Depends(get_current_admin), db: Session = Depends(get_db)):
    return MyProfileOut.model_validate(admin).model_copy(update={
        "traffic_coverage": active_coverage(db, admin),
        "announcements_enabled": get_settings().announcements_enabled,
        "public_holidays": dict(GHANA_PUBLIC_HOLIDAYS),
    })

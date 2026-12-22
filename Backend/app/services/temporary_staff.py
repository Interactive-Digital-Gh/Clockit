"""Setup and session rules for personal-email staff accounts."""

import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Employee, Profile
from ..security import hash_password
from .mailer import send_email

SESSION_VERSION_CLAIM = "temporary_staff_version"


def temporary_employee(db: Session, email: str, *, for_update: bool = False) -> Employee | None:
    stmt = select(Employee).where(
        func.lower(func.trim(Employee.email)) == email.strip().lower(),
        Employee.temporary_access_ends_on.is_not(None),
    )
    return db.scalar(stmt.with_for_update() if for_update else stmt)


def require_temporary_session(db: Session, account: Employee | Profile, payload: dict) -> Employee | None:
    if isinstance(account, Profile):
        if account.temporary_employee_id is None:
            return None
        employee = db.get(Employee, account.temporary_employee_id)
    elif account.temporary_access_ends_on is not None:
        employee = account
    else:
        return None

    if (
        employee is None or employee.temporary_account_status != "active"
        or payload.get(SESSION_VERSION_CLAIM) != employee.temporary_auth_version
    ):
        raise HTTPException(401, "Temporary staff session has ended. Sign in again if your account is active.")
    return employee


def invite(db: Session, employee: Employee) -> bool:
    db.refresh(employee, with_for_update=True)
    if employee.temporary_account_status != "pending":
        raise HTTPException(409, "This account is no longer waiting for setup.")
    password = secrets.token_urlsafe(24)
    password_hash = hash_password(password)
    employee.temporary_setup_hash = password_hash
    employee.temporary_setup_expires_at = datetime.now(timezone.utc) + timedelta(hours=48)
    employee_id = employee.id
    db.commit()

    # Deliver only the current invitation. Hold the row until the relay answers
    # so a resend cannot replace the credential while this email is being sent.
    current = db.get(Employee, employee_id, with_for_update=True)
    if current is None or current.temporary_setup_hash != password_hash or current.temporary_account_status != "pending":
        db.commit()
        return False
    app_url = get_settings().app_url.rstrip("/")
    body = (
        f"Hi {current.name},\n\n"
        f"You've been added to Clockit. Your placement type is {current.employment_type}. "
        f"Your account is available through {current.temporary_access_ends_on:%d %B %Y} (Ghana time).\n\n"
        f"Set up your account: {app_url}/login/setup\n"
        f"Email: {current.email}\n"
        f"One-time setup password: {password}\n\n"
        "Use the setup password within 48 hours to choose your own password. "
        "Then sign in to Clockit with your email and the password you chose. "
        "If the invitation expires, ask your HR or IT contact for another one.\n"
    )
    sent = send_email(current.email, "Set up your Clockit account", body)
    db.commit()
    return sent


def validate_new_password(password: str) -> None:
    if not 15 <= len(password) <= 128 or not password.strip():
        raise HTTPException(400, "Use a password with 15 to 128 characters.")

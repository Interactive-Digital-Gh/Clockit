"""Authentication for employees (mobile) and admins (dashboard)."""

from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import Principal, get_principal
from ..models import Employee, Profile
from ..schemas import (
    AccessToken,
    EmployeePasswordLogin,
    GoogleLogin,
    Me,
    PasswordLogin,
    RefreshRequest,
    TemporaryStaffPasswordChange,
    TemporaryStaffSetup,
    TokenPair,
)
from ..security import (
    TYPE_ADMIN,
    TYPE_EMPLOYEE,
    create_access_token,
    create_refresh_token,
    decode_refresh_token,
    hash_password,
    verify_google_id_token,
    verify_password,
)
from ..services.attendance import find_agency_by_email_domain, get_default_agency
from ..services.temporary_staff import (
    SESSION_VERSION_CLAIM,
    require_temporary_session,
    temporary_employee,
    validate_new_password,
)
from ..services.traffic import TRAFFIC_EMAIL

router = APIRouter(prefix="/auth", tags=["auth"])
# Do comparable password verification work even when no login record matches.
_DUMMY_PASSWORD_HASH = hash_password("unused employee password")


def _tokens(subject: str, token_type: str, extra: dict, temporary_staff: Employee | None = None) -> TokenPair:
    session = {SESSION_VERSION_CLAIM: temporary_staff.temporary_auth_version} if temporary_staff else {}
    return TokenPair(
        access_token=create_access_token(subject, token_type, {**extra, **session}),
        refresh_token=create_refresh_token(subject, token_type, session),
    )


def _employee_tokens(emp: Employee) -> TokenPair:
    return _tokens(
        str(emp.id), TYPE_EMPLOYEE, {"agency_id": str(emp.agency_id) if emp.agency_id else None},
        emp if emp.temporary_access_ends_on is not None else None,
    )


def _login_employee(db: Session, identity: dict) -> TokenPair:
    """Link Google identity, claiming an HR pre-registered row by email if
    present, otherwise self-register a new employee."""
    if temporary_employee(db, identity["email"]):
        raise HTTPException(403, "Sign in with your Clockit password.")
    emp = db.scalar(select(Employee).where(Employee.google_sub == identity["sub"]))
    if emp is None:
        emp = db.scalar(
            select(Employee).where(
                Employee.google_sub.is_(None),
                func.lower(Employee.email) == identity["email"],
            )
        )
        if emp is not None:
            emp.google_sub = identity["sub"]
        else:
            agency = find_agency_by_email_domain(db, identity["email"]) or get_default_agency(db)
            emp = Employee(
                name=identity["name"],
                email=identity["email"],
                google_sub=identity["sub"],
                agency_id=agency.id if agency else None,
                is_active=True,
            )
            db.add(emp)
        db.commit()
        db.refresh(emp)

    return _employee_tokens(emp)


def _login_admin(db: Session, identity: dict) -> TokenPair:
    """First-ever profile becomes super_admin; everyone after defaults to
    employee (personal view only) and must be promoted."""
    prof = db.scalar(select(Profile).where(Profile.google_sub == identity["sub"]))
    if prof is None:
        prof = db.scalar(select(Profile).where(func.lower(Profile.email) == identity["email"]))
        if prof is not None:
            if prof.is_temporary_staff:
                raise HTTPException(403, "Sign in with your Clockit password.")
            prof.google_sub = identity["sub"]
        else:
            is_first = db.scalar(select(func.count()).select_from(Profile)) == 0
            if is_first and identity["email"] == TRAFFIC_EMAIL:
                raise HTTPException(403, "An administrator must set up Clockit first.")
            prof = Profile(
                email=identity["email"],
                full_name=identity["name"],
                google_sub=identity["sub"],
                role="super_admin" if is_first else "employee",
            )
            db.add(prof)
        db.commit()
        db.refresh(prof)

    return _tokens(str(prof.id), TYPE_ADMIN, {"role": prof.role})


@router.post("/google/employee", response_model=TokenPair)
def login_employee(body: GoogleLogin, db: Session = Depends(get_db)) -> TokenPair:
    """Mobile sign-in with a Google ID token."""
    return _login_employee(db, verify_google_id_token(body.id_token))


@router.post("/google/admin", response_model=TokenPair)
def login_admin(body: GoogleLogin, db: Session = Depends(get_db)) -> TokenPair:
    """Dashboard sign-in with a Google ID token."""
    return _login_admin(db, verify_google_id_token(body.id_token))


@router.post("/login/password", response_model=TokenPair)
def login_password(body: PasswordLogin, db: Session = Depends(get_db)) -> TokenPair:
    """Dashboard sign-in with an email and password, independent of Google."""
    prof = db.scalar(select(Profile).where(func.lower(Profile.email) == body.email.lower()))
    employee = db.get(Employee, prof.temporary_employee_id) if prof and prof.is_temporary_staff else None
    if prof and prof.is_temporary_staff:
        password_hash = employee.temporary_password_hash if employee and employee.temporary_account_status == "active" else None
    else:
        password_hash = prof.password_hash if prof else None
    matches = verify_password(body.password.get_secret_value(), password_hash or _DUMMY_PASSWORD_HASH)
    if not prof or not password_hash or not matches:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    return _tokens(str(prof.id), TYPE_ADMIN, {"role": prof.role}, employee)


@router.post("/login/password/employee", response_model=TokenPair)
def login_employee_password(body: EmployeePasswordLogin, db: Session = Depends(get_db)) -> TokenPair:
    """Sign in to the mobile app as an existing employee with a provisioned password."""
    invalid_credentials = HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    password = body.password.get_secret_value()
    if not 8 <= len(password) <= 256:
        raise invalid_credentials

    emp = db.scalar(
        select(Employee).where(
            func.lower(func.trim(Employee.email)) == func.lower(body.email),
            or_(Employee.password_hash.is_not(None), Employee.temporary_password_hash.is_not(None)),
            Employee.is_active.is_(True),
        )
    )
    password_hash = (emp.temporary_password_hash or emp.password_hash) if emp else None
    password_matches = verify_password(password, password_hash or _DUMMY_PASSWORD_HASH)
    if (
        emp is None or not password_matches
        or (emp.temporary_access_ends_on is not None and emp.temporary_account_status != "active")
    ):
        raise invalid_credentials
    return _employee_tokens(emp)


@router.post("/temporary/setup", status_code=status.HTTP_204_NO_CONTENT)
def setup_temporary_account(body: TemporaryStaffSetup, db: Session = Depends(get_db)):
    invalid = HTTPException(400, "The email or setup password is invalid or expired. Ask HR or IT for a new invitation.")
    temporary_password = body.temporary_password.get_secret_value()
    new_password = body.new_password.get_secret_value()
    validate_new_password(new_password)
    if len(temporary_password) != 32:
        raise invalid
    employee = temporary_employee(db, body.email, for_update=True)
    setup_hash = employee.temporary_setup_hash if employee else None
    matches = verify_password(temporary_password, setup_hash or _DUMMY_PASSWORD_HASH)
    if not employee or employee.temporary_account_status != "pending" or not setup_hash or not matches:
        raise invalid
    expires = employee.temporary_setup_expires_at
    if expires is None or expires.replace(tzinfo=expires.tzinfo or timezone.utc) <= datetime.now(timezone.utc):
        raise invalid
    if temporary_password == new_password:
        raise HTTPException(400, "Choose a password different from the setup password.")
    employee.temporary_password_hash = hash_password(new_password)
    employee.temporary_setup_hash = None
    employee.temporary_setup_expires_at = None
    employee.temporary_auth_version += 1
    db.commit()


@router.post("/temporary/password", status_code=status.HTTP_204_NO_CONTENT)
def change_temporary_password(
    body: TemporaryStaffPasswordChange,
    principal: Principal = Depends(get_principal),
    db: Session = Depends(get_db),
):
    employee_id = principal.profile.temporary_employee_id if principal.profile else principal.employee.id
    employee = db.get(Employee, employee_id, with_for_update=True, populate_existing=True) if employee_id else None
    if employee is None or employee.temporary_account_status != "active":
        raise HTTPException(403, "This password form is for active temporary staff accounts.")
    current_password = body.current_password.get_secret_value()
    new_password = body.new_password.get_secret_value()
    validate_new_password(new_password)
    if len(current_password) > 128 or not verify_password(current_password, employee.temporary_password_hash):
        raise HTTPException(400, "Current password is incorrect.")
    if current_password == new_password:
        raise HTTPException(400, "Choose a password different from your current password.")
    employee.temporary_password_hash = hash_password(new_password)
    employee.temporary_auth_version += 1
    db.commit()


@router.post("/refresh", response_model=AccessToken)
def refresh(body: RefreshRequest, db: Session = Depends(get_db)) -> AccessToken:
    payload = decode_refresh_token(body.refresh_token)
    try:
        subject = UUID(payload["sub"])
    except (KeyError, TypeError, ValueError):
        raise HTTPException(401, "Invalid account identifier")
    token_type = payload.get("type")

    if token_type == TYPE_EMPLOYEE:
        emp = db.get(Employee, subject)
        if not emp or not emp.is_active:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Employee not found or inactive")
        extra = {"agency_id": str(emp.agency_id) if emp.agency_id else None}
        employee = require_temporary_session(db, emp, payload)
    elif token_type == TYPE_ADMIN:
        prof = db.get(Profile, subject)
        if not prof:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Profile not found")
        extra = {"role": prof.role}
        employee = require_temporary_session(db, prof, payload)
    else:
        raise HTTPException(401, "Unknown token type")

    if employee:
        extra[SESSION_VERSION_CLAIM] = employee.temporary_auth_version
    deadline = datetime.fromtimestamp(payload["exp"], tz=timezone.utc)
    return AccessToken(access_token=create_access_token(str(subject), token_type, extra, deadline=deadline))


@router.get("/me", response_model=Me)
def me(principal: Principal = Depends(get_principal)) -> Me:
    if principal.type == TYPE_EMPLOYEE:
        e = principal.employee
        return Me(type="employee", id=e.id, email=e.email, name=e.name, agency_id=e.agency_id)
    p = principal.profile
    return Me(type="admin", id=p.id, email=p.email, name=p.full_name, role=p.role)

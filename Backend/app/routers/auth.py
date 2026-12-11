"""Authentication for employees (mobile) and admins (dashboard)."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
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
from ..services.traffic import TRAFFIC_EMAIL

router = APIRouter(prefix="/auth", tags=["auth"])
# Do comparable password verification work even when no login record matches.
_DUMMY_PASSWORD_HASH = hash_password("unused employee password")


def _tokens(subject: str, token_type: str, extra: dict) -> TokenPair:
    return TokenPair(
        access_token=create_access_token(subject, token_type, extra),
        refresh_token=create_refresh_token(subject, token_type),
    )


def _employee_tokens(emp: Employee) -> TokenPair:
    return _tokens(
        str(emp.id), TYPE_EMPLOYEE, {"agency_id": str(emp.agency_id) if emp.agency_id else None}
    )


def _login_employee(db: Session, identity: dict) -> TokenPair:
    """Link Google identity, claiming an HR pre-registered row by email if
    present, otherwise self-register a new employee."""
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
    """Dashboard sign-in with an email/password — for profiles that have a
    password set via PATCH /profiles/{id}/password, independent of Google."""
    prof = db.scalar(select(Profile).where(func.lower(Profile.email) == body.email.lower()))
    if prof is None or not prof.password_hash or not verify_password(body.password, prof.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    return _tokens(str(prof.id), TYPE_ADMIN, {"role": prof.role})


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
            Employee.password_hash.is_not(None),
            Employee.is_active.is_(True),
        )
    )
    password_matches = verify_password(password, emp.password_hash if emp else _DUMMY_PASSWORD_HASH)
    if emp is None or not password_matches:
        raise invalid_credentials
    return _employee_tokens(emp)


@router.post("/refresh", response_model=AccessToken)
def refresh(body: RefreshRequest, db: Session = Depends(get_db)) -> AccessToken:
    payload = decode_refresh_token(body.refresh_token)
    subject, token_type = payload["sub"], payload["type"]

    if token_type == TYPE_EMPLOYEE:
        emp = db.get(Employee, subject)
        if not emp or not emp.is_active:
            from fastapi import HTTPException, status

            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Employee not found or inactive")
        extra = {"agency_id": str(emp.agency_id) if emp.agency_id else None}
    else:
        prof = db.get(Profile, subject)
        if not prof:
            from fastapi import HTTPException, status

            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Profile not found")
        extra = {"role": prof.role}

    deadline = datetime.fromtimestamp(payload["exp"], tz=timezone.utc)
    return AccessToken(access_token=create_access_token(subject, token_type, extra, deadline=deadline))


@router.get("/me", response_model=Me)
def me(principal: Principal = Depends(get_principal)) -> Me:
    if principal.type == TYPE_EMPLOYEE:
        e = principal.employee
        return Me(type="employee", id=e.id, email=e.email, name=e.name, agency_id=e.agency_id)
    p = principal.profile
    return Me(type="admin", id=p.id, email=p.email, name=p.full_name, role=p.role)

"""Employee management. Reads: any admin. Writes: admin-tier roles."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from ..database import get_db
from ..deps import get_current_employee, require_roles
from ..models import ADMIN_ROLES, ROLE_EMPLOYEE, USER_MANAGER_ROLES, VIEW_ALL_ROLES, Agency, Employee, Profile, StaffWorkDay
from ..schemas import (
    EmployeeCreate,
    EmployeeOut,
    EmployeePasswordUpdate,
    EmployeeSelfUpdate,
    EmployeeUpdate,
    RiteVizorRosterApply,
    RiteVizorRosterPreview,
    TemporaryStaffCreate,
    TemporaryStaffInvitation,
)
from ..security import hash_password
from ..services.attendance import today
from ..services.ritevizor import sync_staff
from ..services.temporary_staff import invite, temporary_employee
from ..services.traffic import TRAFFIC_EMAIL
from ..services.work_schedule import pattern_for_employee, with_pattern

router = APIRouter(prefix="/employees", tags=["employees"])


@router.get("/me", response_model=EmployeeOut)
def my_employee(db: Session = Depends(get_db), emp: Employee = Depends(get_current_employee)):
    """The signed-in employee's own full record (mobile app)."""
    return db.scalar(
        select(Employee).options(joinedload(Employee.agency)).where(Employee.id == emp.id)
    )


@router.patch("/me", response_model=EmployeeOut)
def update_my_employee(
    body: EmployeeSelfUpdate,
    db: Session = Depends(get_db),
    emp: Employee = Depends(get_current_employee),
):
    """Self-service: set your name/department during mobile onboarding.
    A non-empty job_title also marks the account as onboarded — sign-ins
    with it skip the onboarding screen."""
    if body.name and body.name.strip():
        emp.name = body.name.strip()
    if body.job_title and body.job_title.strip():
        emp.job_title = body.job_title.strip()
    db.commit()
    return db.scalar(
        select(Employee).options(joinedload(Employee.agency)).where(Employee.id == emp.id)
    )


@router.get("", response_model=list[EmployeeOut])
def list_employees(
    db: Session = Depends(get_db),
    _=Depends(require_roles(*VIEW_ALL_ROLES)),
    search: str | None = Query(None, description="Match name/email/emp_id"),
    agency_id: uuid.UUID | None = None,
    is_active: bool | None = None,
):
    stmt = select(Employee).options(
        joinedload(Employee.agency),
        selectinload(Employee.planned_days).load_only(StaffWorkDay.day, StaffWorkDay.planned_location),
    ).order_by(Employee.name)
    if search:
        like = f"%{search}%"
        stmt = stmt.where(
            or_(Employee.name.ilike(like), Employee.email.ilike(like), Employee.emp_id.ilike(like))
        )
    if agency_id is not None:
        stmt = stmt.where(Employee.agency_id == agency_id)
    if is_active is not None:
        stmt = stmt.where(Employee.is_active == is_active)
    return db.scalars(stmt).all()


@router.get("/{employee_id}", response_model=EmployeeOut)
def get_employee(
    employee_id: uuid.UUID, db: Session = Depends(get_db), _=Depends(require_roles(*VIEW_ALL_ROLES))
):
    emp = db.get(Employee, employee_id)
    if not emp:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    return emp


@router.post("", response_model=EmployeeOut, status_code=status.HTTP_201_CREATED)
def create_employee(
    body: EmployeeCreate, db: Session = Depends(get_db), _=Depends(require_roles(*ADMIN_ROLES))
):
    values = body.model_dump()
    if body.email and temporary_employee(db, body.email):
        raise HTTPException(409, "This email already belongs to a temporary staff account.")
    if body.work_schedule is not None:
        if body.work_schedule.shift_hours is not None:
            raise HTTPException(422, "Custom shift hours are available for temporary staff.")
        values["work_schedule"] = body.work_schedule.model_dump(mode="json", exclude={"previous", "shift_hours"})
    emp = Employee(**values)
    db.add(emp)
    db.commit()
    db.refresh(emp)
    return emp


@router.post("/ritevizor/preview", response_model=RiteVizorRosterPreview)
def preview_ritevizor_staff(db: Session = Depends(get_db), _=Depends(require_roles(*ADMIN_ROLES))):
    return sync_staff(db)


@router.post("/ritevizor/apply", response_model=RiteVizorRosterPreview)
def apply_ritevizor_staff(
    body: RiteVizorRosterApply, db: Session = Depends(get_db), _=Depends(require_roles(*ADMIN_ROLES)),
):
    return sync_staff(db, body.revision)


@router.post("/temporary", response_model=TemporaryStaffInvitation, status_code=status.HTTP_201_CREATED)
def create_temporary_staff(
    body: TemporaryStaffCreate, db: Session = Depends(get_db), _=Depends(require_roles(*ADMIN_ROLES)),
):
    start = today()
    if body.access_ends_on < start:
        raise HTTPException(400, "Choose an access end date of today or later.")
    agency = db.get(Agency, body.agency_id)
    if agency is None or not agency.is_active:
        raise HTTPException(400, "Choose an active agency.")
    email = body.email.lower()
    conflict = HTTPException(409, "This email already belongs to a Clockit account or employee record.")
    if email == TRAFFIC_EMAIL or db.scalar(select(Profile.id).where(func.lower(func.trim(Profile.email)) == email)):
        raise conflict
    if db.scalar(select(Employee.id).where(func.lower(func.trim(Employee.email)) == email).limit(1)):
        raise conflict

    employee = Employee(
        id=uuid.uuid4(), name=body.name, email=email, agency=agency,
        employment_type=body.employment_type, date_join=start, temporary_access_ends_on=body.access_ends_on,
        is_active=True,
    )
    db.add(employee)
    try:
        db.flush()
        db.add(Profile(email=email, full_name=body.name, role=ROLE_EMPLOYEE, temporary_employee_id=employee.id))
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise conflict from exc
    sent = invite(db, employee)
    return TemporaryStaffInvitation(employee=EmployeeOut.model_validate(employee), invitation_sent=sent)


@router.post("/{employee_id}/temporary-invitation", response_model=TemporaryStaffInvitation)
def resend_temporary_staff_invitation(
    employee_id: uuid.UUID, db: Session = Depends(get_db), _=Depends(require_roles(*ADMIN_ROLES)),
):
    employee = db.get(Employee, employee_id, with_for_update=True)
    if employee is None or employee.temporary_access_ends_on is None:
        raise HTTPException(404, "Temporary staff account not found.")
    sent = invite(db, employee)
    return TemporaryStaffInvitation(employee=EmployeeOut.model_validate(employee), invitation_sent=sent)


@router.patch("/{employee_id}", response_model=EmployeeOut)
def update_employee(
    employee_id: uuid.UUID,
    body: EmployeeUpdate,
    db: Session = Depends(get_db),
    _=Depends(require_roles(*ADMIN_ROLES)),
):
    emp = db.get(Employee, employee_id, with_for_update=bool({"email", "work_schedule", "is_active"} & body.model_fields_set))
    if not emp:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    values = body.model_dump(exclude_unset=True)
    if body.work_schedule is not None:
        pattern = pattern_for_employee(emp, body.work_schedule)
        values["work_schedule"] = with_pattern(emp.work_schedule, pattern)
    if "email" in values:
        current_email = (emp.email or "").strip().lower()
        new_email = (values["email"] or "").strip().lower()
        if new_email != current_email:
            if emp.temporary_access_ends_on is not None:
                raise HTTPException(409, "The email for a temporary staff account cannot be changed.")
            if new_email and temporary_employee(db, new_email):
                raise HTTPException(409, "This email already belongs to a temporary staff account.")
            emp.password_hash = None
        elif emp.temporary_access_ends_on is not None:
            values.pop("email")
    if values.get("is_active") is False and emp.temporary_access_ends_on is not None and emp.is_active:
        emp.temporary_auth_version += 1
        emp.temporary_setup_hash = None
        emp.temporary_setup_expires_at = None
    for key, value in values.items():
        setattr(emp, key, value)
    db.commit()
    db.refresh(emp)
    return emp


@router.patch("/{employee_id}/password", status_code=status.HTTP_204_NO_CONTENT)
def set_employee_password(
    employee_id: uuid.UUID,
    body: EmployeePasswordUpdate,
    db: Session = Depends(get_db),
    _=Depends(require_roles(*USER_MANAGER_ROLES)),
):
    password = body.password.get_secret_value()
    if not 8 <= len(password) <= 256:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Use a password with 8 to 256 characters.")
    hashed = hash_password(password)

    emp = db.get(Employee, employee_id, with_for_update=True)
    if not emp:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    if emp.temporary_access_ends_on is not None:
        raise HTTPException(409, "Temporary staff set their own password during account setup.")
    if not emp.email or not emp.email.strip() or not emp.is_active:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "An active employee with a work email is required.")

    emp.password_hash = hashed
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if getattr(getattr(exc.orig, "diag", None), "constraint_name", None) != "uq_employees_password_email":
            raise
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Another employee with this email already has a password."
        ) from exc

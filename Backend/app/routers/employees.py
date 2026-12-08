"""Employee management. Reads: any admin. Writes: admin-tier roles."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from ..database import get_db
from ..deps import get_current_employee, require_roles
from ..models import ADMIN_ROLES, USER_MANAGER_ROLES, VIEW_ALL_ROLES, Employee, StaffWorkDay
from ..schemas import (
    EmployeeCreate,
    EmployeeOut,
    EmployeePasswordUpdate,
    EmployeeSelfUpdate,
    EmployeeUpdate,
)
from ..security import hash_password
from ..services.work_schedule import with_pattern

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
    if body.work_schedule is not None:
        values["work_schedule"] = body.work_schedule.model_dump(mode="json", exclude={"previous"})
    emp = Employee(**values)
    db.add(emp)
    db.commit()
    db.refresh(emp)
    return emp


@router.patch("/{employee_id}", response_model=EmployeeOut)
def update_employee(
    employee_id: uuid.UUID,
    body: EmployeeUpdate,
    db: Session = Depends(get_db),
    _=Depends(require_roles(*ADMIN_ROLES)),
):
    emp = db.get(Employee, employee_id, with_for_update=bool({"email", "work_schedule"} & body.model_fields_set))
    if not emp:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    values = body.model_dump(exclude_unset=True)
    if body.work_schedule is not None:
        pattern = body.work_schedule.model_dump(mode="json", exclude={"previous"})
        values["work_schedule"] = with_pattern(emp.work_schedule, pattern)
    if "email" in values:
        current_email = (emp.email or "").strip().lower()
        new_email = (values["email"] or "").strip().lower()
        if new_email != current_email:
            emp.password_hash = None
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

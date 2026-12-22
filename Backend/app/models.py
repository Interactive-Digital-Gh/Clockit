"""SQLAlchemy 2.0 models — the single source of truth for the schema.

Mirrors the tables the mobile app and dashboard used on Supabase, minus
Supabase-specific auth/RLS. Google identity is linked via `google_sub`.
"""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    String,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base

# Roles (mirrors Dashboard/lib/types.ts)
ROLE_SUPER_ADMIN = "super_admin"
ROLE_IT = "it"
ROLE_HR = "hr"
ROLE_FRONT_DESK = "front_desk"
# Regular staff: dashboard shows only their own attendance. Default for
# new sign-ups until promoted.
ROLE_EMPLOYEE = "employee"
ALL_ROLES = (ROLE_SUPER_ADMIN, ROLE_IT, ROLE_HR, ROLE_FRONT_DESK, ROLE_EMPLOYEE)
# Roles allowed to browse other people's attendance/employee data.
VIEW_ALL_ROLES = (ROLE_SUPER_ADMIN, ROLE_IT, ROLE_HR, ROLE_FRONT_DESK)
ADMIN_ROLES = (ROLE_SUPER_ADMIN, ROLE_IT, ROLE_HR)
USER_MANAGER_ROLES = (ROLE_SUPER_ADMIN, ROLE_IT)


class Agency(Base):
    __tablename__ = "agencies"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    agency_code: Mapped[str | None] = mapped_column(String)
    address: Mapped[str | None] = mapped_column(String)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    # { allowed_public_ips: [...], allowed_subnets: [...], description: "..." }
    network_config: Mapped[dict | None] = mapped_column(JSONB)
    # Email domains that map to this agency, e.g. ["interactivedigital.com"]
    email_domains: Mapped[list | None] = mapped_column(JSONB)
    # GPS geofence: the office's coordinates + how far (meters) a clock-in may
    # be from them and still count as on-site.
    latitude: Mapped[float | None] = mapped_column(Numeric(9, 6))
    longitude: Mapped[float | None] = mapped_column(Numeric(9, 6))
    geofence_radius_m: Mapped[int | None] = mapped_column(Integer, server_default=text("150"))

    logo_png: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    logo_version: Mapped[str | None] = mapped_column(String(64))

    employees: Mapped[list["Employee"]] = relationship(back_populates="agency")


class Employee(Base):
    __tablename__ = "employees"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    email: Mapped[str | None] = mapped_column(String, index=True)
    emp_id: Mapped[str | None] = mapped_column(String)
    job_title: Mapped[str | None] = mapped_column(String)
    employment_type: Mapped[str | None] = mapped_column(String)
    agency_assigned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    work_schedule: Mapped[dict | None] = mapped_column(JSONB)
    date_join: Mapped[date | None] = mapped_column(Date)
    agency_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("agencies.id", ondelete="SET NULL")
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    # Linked Google identity ("sub" claim). Null = pre-registered by HR,
    # not yet claimed on first sign-in.
    google_sub: Mapped[str | None] = mapped_column(String, unique=True)
    password_hash: Mapped[str | None] = mapped_column(String)
    temporary_access_ends_on: Mapped[date | None] = mapped_column(Date)
    temporary_password_hash: Mapped[str | None] = mapped_column(String)
    temporary_setup_hash: Mapped[str | None] = mapped_column(String)
    temporary_setup_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    temporary_auth_version: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    ritevizor_id: Mapped[str | None] = mapped_column(String(128), unique=True)
    ritevizor_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )

    __table_args__ = (
        Index(
            "uq_employees_password_email",
            func.lower(func.trim(email)),
            unique=True,
            postgresql_where=password_hash.is_not(None) | temporary_access_ends_on.is_not(None),
            sqlite_where=password_hash.is_not(None) | temporary_access_ends_on.is_not(None),
        ),
    )

    agency: Mapped["Agency | None"] = relationship(back_populates="employees")
    attendance: Mapped[list["AttendanceRecord"]] = relationship(
        back_populates="employee", cascade="all, delete-orphan"
    )
    planned_days: Mapped[list["StaffWorkDay"]] = relationship(
        primaryjoin="and_(Employee.id == StaffWorkDay.employee_id, StaffWorkDay.planned_location.is_not(None))",
        viewonly=True,
    )

    @property
    def temporary_account_status(self) -> str | None:
        if self.temporary_access_ends_on is None:
            return None
        from .services.attendance import today

        if not self.is_active:
            return "disabled"
        if self.temporary_access_ends_on < today():
            return "expired"
        return "active" if self.temporary_password_hash else "pending"

    @property
    def ritevizor_linked(self) -> bool:
        return self.ritevizor_id is not None

    @property
    def assignments(self) -> dict[date, str]:
        modes = {"home": "remote", "client_program": "off_site"}
        return {row.day: modes.get(row.planned_location, row.planned_location) for row in self.planned_days}

    def work_mode_on(self, day: date) -> str | None:
        from .services.public_holidays import GHANA_PUBLIC_HOLIDAYS
        from .services.work_schedule import scheduled_mode
        assignment = self.assignments.get(day)
        if assignment is not None:
            return assignment
        return "off" if day in GHANA_PUBLIC_HOLIDAYS else scheduled_mode(self.work_schedule, day)

    @property
    def expected_work_mode(self) -> str | None:
        from .services.attendance import today
        return self.work_mode_on(today())


class StaffWorkDay(Base):
    __tablename__ = "staff_work_days"

    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), primary_key=True
    )
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    planned_location: Mapped[str | None] = mapped_column(String(24))
    assignment_detail: Mapped[str | None] = mapped_column(String(120))
    reconciled_location: Mapped[str | None] = mapped_column(String(24))
    reconciliation_note: Mapped[str | None] = mapped_column(String(500))
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="SET NULL")
    )
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)


class AttendanceRecord(Base):
    __tablename__ = "attendance_records"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), nullable=False
    )
    date: Mapped[date] = mapped_column(Date, nullable=False)
    clock_in_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    clock_out_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    scheduled_start_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    scheduled_end_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    shift_check_ins: Mapped[list[dict] | None] = mapped_column(JSONB, nullable=True)
    status: Mapped[str] = mapped_column(String, nullable=False, server_default=text("'present'"))
    late_reason: Mapped[str | None] = mapped_column(String(500))
    work_location_note: Mapped[str | None] = mapped_column(String(500))
    work_location_note_required: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    total_hours: Mapped[float | None] = mapped_column(Numeric(6, 2))
    verification_method: Mapped[str] = mapped_column(
        String, nullable=False, server_default=text("'manual'")
    )
    # Was this clock-in made from the office network?
    location_verified: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    # Which signal matched: 'office_ip' | 'office_gps' | 'office_subnet' | 'off_site'
    verification_source: Mapped[str] = mapped_column(
        String, nullable=False, server_default=text("'off_site'")
    )
    # Audit: what the server observed vs what the device reported.
    clock_in_public_ip: Mapped[str | None] = mapped_column(String)
    clock_in_local_ip: Mapped[str | None] = mapped_column(String)
    clock_in_latitude: Mapped[float | None] = mapped_column(Numeric(9, 6))
    clock_in_longitude: Mapped[float | None] = mapped_column(Numeric(9, 6))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )

    employee: Mapped["Employee"] = relationship(back_populates="attendance")
    sessions: Mapped[list["AttendanceSession"]] = relationship(
        back_populates="attendance_record", cascade="all, delete-orphan"
    )

    __table_args__ = (
        # One attendance row per employee per day.
        CheckConstraint("clock_out_time IS NULL OR clock_out_time >= clock_in_time",
                        name="attendance_clockout_after_clockin"),
    )


class AttendanceSession(Base):
    """One continuous on-site visit within a day. AttendanceRecord stays the
    one-row-per-employee-per-day summary (first clock-in, total hours, status);
    this table is what makes multiple clock-in/out cycles per day possible —
    leaving and returning opens a new session under the same day's record."""

    __tablename__ = "attendance_sessions"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    attendance_record_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("attendance_records.id", ondelete="CASCADE"), nullable=False
    )
    clock_in_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # Null while this specific session is still open (employee currently on-site).
    clock_out_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    verification_method: Mapped[str] = mapped_column(
        String, nullable=False, server_default=text("'manual'")
    )
    location_verified: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    verification_source: Mapped[str] = mapped_column(
        String, nullable=False, server_default=text("'off_site'")
    )
    # Keep the acting profile's email at the time of the assisted clock-in.
    clocked_in_by: Mapped[str | None] = mapped_column(String)
    clock_in_reason: Mapped[str | None] = mapped_column(String(500))
    clock_in_public_ip: Mapped[str | None] = mapped_column(String)
    clock_in_local_ip: Mapped[str | None] = mapped_column(String)
    clock_in_latitude: Mapped[float | None] = mapped_column(Numeric(9, 6))
    clock_in_longitude: Mapped[float | None] = mapped_column(Numeric(9, 6))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )

    attendance_record: Mapped["AttendanceRecord"] = relationship(back_populates="sessions")

    __table_args__ = (
        CheckConstraint("clock_out_time IS NULL OR clock_out_time >= clock_in_time",
                        name="attendance_session_clockout_after_clockin"),
    )


class AttendanceQr(Base):
    """The rotating attendance QR token. The newest row is the active one;
    older rows are kept as an audit trail of rotations."""

    __tablename__ = "attendance_qr_tokens"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    token: Mapped[str] = mapped_column(String, nullable=False, unique=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    rotated_by: Mapped[str | None] = mapped_column(String)  # profile email, for the audit trail


class AttendanceQrSettings(Base):
    """Automatic refresh interval for the shared attendance QR code."""

    __tablename__ = "attendance_qr_settings"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    rotation_seconds: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("30"))
    updated_by: Mapped[str | None] = mapped_column(String)  # profile email
    # Set explicitly on every PATCH (see routers/attendance.py) rather than
    # relying on an onupdate= hook, to avoid adding a new sqlalchemy.func import.
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class PushToken(Base):
    """An Expo push token for one of an employee's devices. An employee may
    have several (multiple devices); re-registering the same token updates
    which employee it belongs to rather than duplicating the row."""

    __tablename__ = "push_tokens"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), nullable=False
    )
    token: Mapped[str] = mapped_column(String, nullable=False, unique=True)
    platform: Mapped[str | None] = mapped_column(String)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


NOTIF_STATUS_SCHEDULED = "scheduled"
NOTIF_STATUS_SENT = "sent"
NOTIF_STATUS_CANCELED = "canceled"


class AdminNotification(Base):
    """An admin-authored broadcast alert, sent immediately or at a future
    time. Delivered to every employee's registered devices (no audience
    targeting yet)."""

    __tablename__ = "admin_notifications"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    title: Mapped[str] = mapped_column(String, nullable=False)
    body: Mapped[str] = mapped_column(String, nullable=False)
    created_by: Mapped[str] = mapped_column(String, nullable=False)  # admin profile email
    status: Mapped[str] = mapped_column(
        String, nullable=False, server_default=text(f"'{NOTIF_STATUS_SCHEDULED}'")
    )
    # Null scheduled_for means it was sent immediately on creation.
    scheduled_for: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    recipient_count: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )

    __table_args__ = (
        CheckConstraint(
            f"status in ('{NOTIF_STATUS_SCHEDULED}', '{NOTIF_STATUS_SENT}', '{NOTIF_STATUS_CANCELED}')",
            name="admin_notifications_status_check",
        ),
    )


class Profile(Base):
    """Dashboard admin user with a role. Distinct from Employee."""

    __tablename__ = "profiles"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    email: Mapped[str] = mapped_column(String, nullable=False, unique=True)
    full_name: Mapped[str | None] = mapped_column(String)
    role: Mapped[str] = mapped_column(String, nullable=False, server_default=text("'employee'"))
    google_sub: Mapped[str | None] = mapped_column(String, unique=True)
    # Optional password sign-in, independent of Google. Null = password login
    # disabled for this profile (the common case — most profiles are Google-only).
    password_hash: Mapped[str | None] = mapped_column(String)
    temporary_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), unique=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )

    @property
    def has_google(self) -> bool:
        return self.google_sub is not None

    @property
    def has_password(self) -> bool:
        return self.password_hash is not None

    @property
    def is_temporary_staff(self) -> bool:
        return self.temporary_employee_id is not None

    __table_args__ = (
        CheckConstraint(
            "role in ('super_admin', 'it', 'hr', 'front_desk', 'employee')",
            name="profiles_role_check",
        ),
        CheckConstraint(
            "temporary_employee_id IS NULL OR role = 'employee'",
            name="profiles_temporary_staff_role_check",
        ),
    )


class TrafficDelegation(Base):
    """Dated coverage granted by a permanent Traffic profile."""

    __tablename__ = "traffic_delegations"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False
    )
    delegate_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True
    )
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint("start_date <= end_date", name="traffic_delegations_date_order"),
        CheckConstraint("owner_id <> delegate_id", name="traffic_delegations_distinct_profiles"),
    )

"""Pydantic v2 request/response schemas."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, EmailStr, Field, SecretStr, StringConstraints, computed_field, field_validator, model_validator

Role = Literal["super_admin", "it", "hr", "front_desk", "employee"]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Auth -------------------------------------------------------------------
class GoogleLogin(BaseModel):
    id_token: str


class RefreshRequest(BaseModel):
    refresh_token: str


class PasswordLogin(BaseModel):
    email: EmailStr
    password: SecretStr


class EmployeePasswordLogin(BaseModel):
    email: EmailStr
    password: SecretStr


class EmployeePasswordUpdate(BaseModel):
    password: SecretStr


class SetPasswordRequest(BaseModel):
    password: str

    @field_validator("password")
    @classmethod
    def _min_length(cls, value: str) -> str:
        if len(value) < 8:
            raise ValueError("password must be at least 8 characters")
        return value


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class AccessToken(BaseModel):
    access_token: str
    token_type: str = "bearer"


class Me(BaseModel):
    type: Literal["employee", "admin"]
    id: uuid.UUID
    email: str | None = None
    name: str | None = None
    role: Role | None = None
    agency_id: uuid.UUID | None = None


# --- Agencies ---------------------------------------------------------------
class NetworkConfig(BaseModel):
    # Office public/WAN IP(s) — the trusted on-site signal (server-observed).
    allowed_public_ips: list[str] = Field(default_factory=list)
    # Device-reported LAN prefixes — secondary hint (e.g. "192.168.10.").
    allowed_subnets: list[str] = Field(default_factory=list)
    description: str | None = None


class AgencyBase(BaseModel):
    name: str
    agency_code: str | None = None
    address: str | None = None
    is_active: bool = True
    network_config: NetworkConfig | None = None
    email_domains: list[str] | None = None
    latitude: float | None = None
    longitude: float | None = None
    geofence_radius_m: int | None = None


class AgencyCreate(AgencyBase):
    pass


class AgencyUpdate(BaseModel):
    name: str | None = None
    agency_code: str | None = None
    address: str | None = None
    is_active: bool | None = None
    network_config: NetworkConfig | None = None
    email_domains: list[str] | None = None
    latitude: float | None = None
    longitude: float | None = None
    geofence_radius_m: int | None = None


class AgencyOut(ORMModel, AgencyBase):
    id: uuid.UUID
    logo_version: str | None = None


class AgencyRef(ORMModel):
    id: uuid.UUID
    name: str


# --- Employees --------------------------------------------------------------
WorkMode = Literal["office", "remote", "off_site", "off"]
ShiftTime = Annotated[str, StringConstraints(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]


class ShiftHours(BaseModel):
    start: ShiftTime
    end: ShiftTime

    @model_validator(mode="after")
    def different_times(self):
        if self.start == self.end:
            raise ValueError("Choose different start and end times")
        return self


class WorkPattern(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pattern: Literal["cycle", "monthly"] = "cycle"
    starts_on: date
    weeks: list[list[WorkMode]] = Field(min_length=1, max_length=52)
    shift_hours: ShiftHours | None = None

    @model_validator(mode="after")
    def valid_pattern(self):
        if self.pattern == "monthly":
            if self.starts_on.day != 1:
                raise ValueError("Monthly schedules must start on the first of a month")
            if len(self.weeks) != 5:
                raise ValueError("Monthly schedules need five date blocks, including days 29–end")
        elif self.starts_on.weekday() != 0:
            raise ValueError("Schedule start must be a Monday")
        return self

    @field_validator("weeks")
    @classmethod
    def seven_days(cls, value: list[list[WorkMode]]) -> list[list[WorkMode]]:
        if any(len(week) != 7 for week in value):
            raise ValueError("Each week must have seven days, Monday through Sunday")
        return value


class WorkSchedule(WorkPattern):
    previous: list[WorkPattern] = Field(default_factory=list)


class PersonalSchedule(BaseModel):
    work_schedule: WorkSchedule | None
    assignments: dict[date, WorkMode]
    agency: str | None
    public_holidays: dict[date, str] = Field(default_factory=dict)


class EmployeeBase(BaseModel):
    work_schedule: WorkSchedule | None = None
    name: str
    email: EmailStr | None = None
    emp_id: str | None = None
    job_title: str | None = None
    employment_type: str | None = None
    date_join: date | None = None
    agency_id: uuid.UUID | None = None
    is_active: bool = True


class EmployeeCreate(EmployeeBase):
    pass


class EmployeeUpdate(BaseModel):
    work_schedule: WorkSchedule | None = None
    name: str | None = None
    email: EmailStr | None = None
    emp_id: str | None = None
    job_title: str | None = None
    employment_type: str | None = None
    date_join: date | None = None
    agency_id: uuid.UUID | None = None
    is_active: bool | None = None


class EmployeeSelfUpdate(BaseModel):
    """What an employee may change about themselves (mobile onboarding)."""

    name: str | None = None
    job_title: str | None = None


class EmployeeOut(ORMModel, EmployeeBase):
    assignments: dict[date, WorkMode] = Field(default_factory=dict)
    expected_work_mode: WorkMode | None = None
    id: uuid.UUID
    agency: AgencyRef | None = None
    temporary_access_ends_on: date | None = None
    temporary_account_status: Literal["pending", "active", "expired", "disabled"] | None = None
    ritevizor_linked: bool = False


class RiteVizorFieldChange(BaseModel):
    before: str | None = None
    after: str


class RiteVizorRosterChange(BaseModel):
    source_id: str
    name: str
    email: str
    agency: str
    action: Literal["add", "update", "link", "review"]
    fields: dict[str, RiteVizorFieldChange] = Field(default_factory=dict)
    reason: str | None = None


class RiteVizorRosterPreview(BaseModel):
    revision: str
    total: int
    unchanged: int
    excluded_companies: dict[str, int]
    changes: list[RiteVizorRosterChange]


class RiteVizorRosterApply(BaseModel):
    revision: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]


class TemporaryStaffCreate(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    email: EmailStr
    agency_id: uuid.UUID
    employment_type: Literal["Intern", "National Service", "Security Officer"]
    access_ends_on: date


class TemporaryStaffInvitation(BaseModel):
    employee: EmployeeOut
    invitation_sent: bool


class TemporaryStaffSetup(BaseModel):
    email: EmailStr
    temporary_password: SecretStr
    new_password: SecretStr


class TemporaryStaffPasswordChange(BaseModel):
    current_password: SecretStr
    new_password: SecretStr


# --- Attendance -------------------------------------------------------------
class ClockInRequest(BaseModel):
    shift_check_in: bool = False
    qr_token: str | None = Field(default=None, max_length=2048)
    # Device-reported LAN IP, validated against the agency's allowed subnets.
    local_ip: str | None = None
    # Device-reported GPS coordinates, checked against the agency's geofence.
    latitude: float | None = None
    longitude: float | None = None
    location_accuracy_m: float | None = None


class EmployeeClockInRequest(BaseModel):
    employee_id: uuid.UUID
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    clock_in_time: AwareDatetime | None = Field(
        default=None, description="Reported arrival today in Ghana (GMT). Omit to use server time."
    )


class LateReasonUpdate(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class WorkLocationNoteUpdate(BaseModel):
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None


class AttendanceSessionOut(ORMModel):
    id: uuid.UUID
    created_at: datetime | None = None
    clock_in_time: datetime
    clock_out_time: datetime | None = None
    verification_method: str
    location_verified: bool
    verification_source: str
    clocked_in_by: str | None = None
    clock_in_reason: str | None = None
    clock_in_public_ip: str | None = None
    clock_in_local_ip: str | None = None
    clock_in_latitude: float | None = None
    clock_in_longitude: float | None = None


class ShiftCheckIn(BaseModel):
    scheduled_at: datetime
    clock_in_time: datetime
    verification_method: str
    verification_source: str
    location_verified: bool
    clock_in_public_ip: str | None = None
    clock_in_local_ip: str | None = None
    clock_in_latitude: float | None = None
    clock_in_longitude: float | None = None


class AttendanceOut(ORMModel):
    id: uuid.UUID
    employee_id: uuid.UUID
    date: date
    clock_in_time: datetime
    clock_out_time: datetime | None = None
    status: str
    scheduled_start_at: datetime | None = None
    scheduled_end_at: datetime | None = None
    shift_check_ins: list[ShiftCheckIn] | None = None
    late_reason: str | None = None
    work_location_note: str | None = None
    work_location_note_required: bool = False
    total_hours: float | None = None
    verification_method: str
    location_verified: bool
    verification_source: str
    clock_in_public_ip: str | None = None
    clock_in_local_ip: str | None = None
    clock_in_latitude: float | None = None
    clock_in_longitude: float | None = None
    sessions: list[AttendanceSessionOut] = []


class EmployeeRef(ORMModel):
    work_schedule: WorkSchedule | None = None
    id: uuid.UUID
    name: str
    email: str | None = None
    agency: AgencyRef | None = None


class AttendanceWithEmployee(AttendanceOut):
    employee: EmployeeRef | None = None


# --- Profiles (admin users) -------------------------------------------------
class ProfileOut(ORMModel):
    id: uuid.UUID
    email: str
    full_name: str | None = None
    role: Role
    created_at: datetime | None = None
    has_google: bool
    has_password: bool
    is_temporary_staff: bool = False

    @computed_field
    @property
    def is_traffic_mailbox(self) -> bool:
        from .services.traffic import TRAFFIC_EMAIL
        return self.email.casefold() == TRAFFIC_EMAIL


class TrafficCoverage(BaseModel):
    start_date: date
    end_date: date


class MyProfileOut(ProfileOut):
    traffic_coverage: TrafficCoverage | None = None
    announcements_enabled: bool = False
    public_holidays: dict[date, str] = Field(default_factory=dict)


class TrafficDelegationCreate(TrafficCoverage):
    model_config = ConfigDict(extra="forbid")
    staff_email: EmailStr

    @model_validator(mode="after")
    def ordered_dates(self):
        if self.end_date < self.start_date:
            raise ValueError("The end date must be on or after the start date.")
        return self


class TrafficDelegationOut(TrafficCoverage):
    id: uuid.UUID
    staff_email: str
    staff_name: str | None


# --- Push notifications ------------------------------------------------------
class PushTokenRegister(BaseModel):
    token: str
    platform: str | None = None


class AdminNotificationCreate(BaseModel):
    title: str
    body: str
    # Null or in the past = send immediately. In the future = scheduled.
    scheduled_for: datetime | None = None

    @field_validator("title", "body")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("must not be blank")
        return value

    @field_validator("scheduled_for")
    @classmethod
    def _require_timezone(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            raise ValueError("scheduled_for must include a UTC offset (e.g. end with 'Z')")
        return value


class AdminNotificationOut(ORMModel):
    id: uuid.UUID
    title: str
    body: str
    created_by: str
    status: str
    scheduled_for: datetime | None = None
    sent_at: datetime | None = None
    recipient_count: int | None = None
    created_at: datetime


class AnnouncementHistory(BaseModel):
    sending_enabled: bool
    announcements: list[AdminNotificationOut]


class ProfileRoleUpdate(BaseModel):
    role: Role


# --- Attendance QR ------------------------------------------------------------
class AttendanceQrOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    token: str
    created_at: datetime | None = None
    rotated_by: str | None = None
    expires_in_seconds: float | None = None


class AttendanceQrSettingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    rotation_seconds: int
    updated_by: str | None = None
    updated_at: datetime | None = None


class AttendanceQrSettingsUpdate(BaseModel):
    rotation_seconds: int = Field(strict=True, ge=1, le=86400)


# --- Reports ----------------------------------------------------------------
class AttendanceSummary(BaseModel):
    date: date
    present: int
    late: int
    total: int


class OverviewMetrics(BaseModel):
    employees: int
    agencies: int
    clocked_in_today: int
    late_today: int


class EmailReportRequest(BaseModel):
    date_from: date
    date_to: date
    # Defaults to the requesting profile's own email.
    to: EmailStr | None = None
    # Optional personal note shown at the top of the email body.
    message: str | None = Field(default=None, max_length=2000)


class EmailReportResult(BaseModel):
    sent: bool
    to: str


StaffLocation = Literal["office", "home", "off_site", "client_program", "off"]


class ScheduleDay(BaseModel):
    day: date
    regular: WorkMode | None
    public_holiday: str | None = None
    assignment: StaffLocation | None
    detail: str | None
    revision: int


class ScheduleWeek(BaseModel):
    days: list[ScheduleDay]
    pattern: WorkPattern | None
    version: str
    can_repeat: bool


class DayAssignment(BaseModel):
    day: date
    location: Literal["office", "home", "off_site", "off"] | None
    revision: int = Field(ge=0)


class WeekChanges(BaseModel):
    days: list[DayAssignment] = Field(min_length=1, max_length=7)
    version: str


class PatternChange(BaseModel):
    pattern: WorkPattern | None
    version: str


class StaffWorkDayOut(ORMModel):
    planned_location: StaffLocation | None = None
    assignment_detail: str | None = None
    reconciled_location: StaffLocation | None = None
    reconciliation_note: str | None = None
    revision: int = Field(default=0, ge=0)


class StaffWorkDayUpdate(StaffWorkDayOut):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    assignment_detail: str | None = Field(default=None, max_length=120)
    reconciliation_note: str | None = Field(default=None, max_length=500)
    revision: int = Field(ge=0)

    @field_validator("assignment_detail", "reconciliation_note")
    @classmethod
    def empty_to_none(cls, value: str | None) -> str | None:
        return value or None

    @model_validator(mode="after")
    def validate_details(self):
        if self.planned_location == "client_program" and not self.assignment_detail:
            raise ValueError("Enter the name of the client program.")
        if self.assignment_detail and not self.planned_location:
            raise ValueError("Choose a planned location before adding details.")
        if bool(self.reconciled_location) != bool(self.reconciliation_note):
            raise ValueError("Choose a reconciled location and enter a reason.")
        return self


class TrafficEmployee(BaseModel):
    id: uuid.UUID
    name: str
    agency: str
    planned: str
    repeat_label: str | None = None
    location: str
    schedule_check: str
    clock_in: datetime | None
    clock_out: datetime | None
    status: str | None
    work_location_note: str | None = None
    work_location_note_required: bool = False
    work_day: StaffWorkDayOut


class TrafficDay(BaseModel):
    day: date
    employees: list[TrafficEmployee]


class TrafficReportEmployee(BaseModel):
    name: str
    agency: str
    on_time: int
    late: int
    missing_days: int
    total_hours: float


class TrafficReportSummary(BaseModel):
    clock_ins: int
    late_arrivals: int
    missing_days: int
    reconciled_days: int
    employees: list[TrafficReportEmployee]

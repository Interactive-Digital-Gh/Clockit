"""Read RiteVizor work profiles and reconcile them with existing Clockit employees."""

import json
import time
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
from typing import Annotated, Literal

import requests
from fastapi import HTTPException
from pydantic import AwareDatetime, BaseModel, EmailStr, Field, StrictBool, StrictInt, StringConstraints, ValidationError, model_validator
from sqlalchemy import select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Agency, Employee, Profile
from ..schemas import RiteVizorFieldChange, RiteVizorRosterChange, RiteVizorRosterPreview
from .attendance import today
from .traffic import TRAFFIC_EMAIL

STAFF_URL = "https://api.ritevizor.ninanigroup.com/api/v1/staff"
PAGE_SIZE = 500
MAX_PAGES = 20
MAX_PAGE_BYTES = 5_000_000

# RiteVizor company names and their existing Clockit agency codes on ID-server.
AGENCY_CODES = {
    "interactive digital": "ID-HQ",
    "the ninani group": "NINANI",
    "rezultz advertising": "RZ-AD",
    "touchpoint magnacarta (tpmc)": "TPMC",
}


class Staff(BaseModel):
    id: Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{1,128}$")]
    full_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    email: EmailStr
    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None
    company: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    status: Literal["ACTIVE", "ON_LEAVE", "OFFBOARDED", "SUSPENDED"]
    is_active: StrictBool
    updated_at: AwareDatetime

    @model_validator(mode="after")
    def consistent_status(self):
        if self.is_active != (self.status == "ACTIVE"):
            raise ValueError("Inconsistent directory employment status")
        return self


class StaffPage(BaseModel):
    page: StrictInt
    page_size: StrictInt
    total: StrictInt = Field(ge=0, le=PAGE_SIZE * MAX_PAGES)
    people: list[Staff] = Field(max_length=PAGE_SIZE)


def _key(value: str | None) -> str:
    return " ".join((value or "").casefold().split())


def _email_key(value: str | None) -> str:
    return (value or "").strip().lower()


def _name_key(value: str) -> str:
    # A matching name is a review signal only. It never links two identities.
    return " ".join(sorted(_key(value).split()))


def fetch_staff() -> list[Staff]:
    key = get_settings().ritevizor_api_key.get_secret_value()
    if not key:
        raise HTTPException(503, "RiteVizor access has not been configured for Clockit.")

    people = []
    source_ids, emails = set(), set()
    total = None
    deadline = time.monotonic() + 25
    try:
        with requests.Session() as client:
            for number in range(1, MAX_PAGES + 1):
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise ValueError("Directory request timed out")
                with client.get(
                    STAFF_URL,
                    params={"page": number, "page_size": PAGE_SIZE, "include_inactive": "true"},
                    headers={"x-api-key": key, "Accept": "application/json"},
                    allow_redirects=False, stream=True, timeout=(min(3, remaining), min(10, remaining)),
                ) as response:
                    if response.status_code != 200:
                        raise ValueError("Directory request was rejected")
                    raw = bytearray()
                    for chunk in response.iter_content(chunk_size=64_000):
                        raw.extend(chunk)
                        if len(raw) > MAX_PAGE_BYTES or time.monotonic() > deadline:
                            raise ValueError("Directory page exceeded its bounds")
                page = StaffPage.model_validate_json(raw)
                if total is None:
                    total = page.total
                if page.page != number or page.page_size != PAGE_SIZE or page.total != total:
                    raise ValueError("Directory pagination changed")
                for person in page.people:
                    email = _email_key(person.email)
                    if person.id in source_ids or email in emails:
                        raise ValueError("Duplicate directory identity")
                    source_ids.add(person.id)
                    emails.add(email)
                    people.append(person)
                if len(people) == total:
                    return people
                if len(people) > total or len(page.people) < PAGE_SIZE:
                    raise ValueError("Incomplete directory response")
    except (requests.RequestException, ValidationError, ValueError):
        raise HTTPException(502, "Clockit could not validate a complete RiteVizor directory. Try again.") from None
    raise HTTPException(502, "The RiteVizor directory exceeded the supported page limit.")


@dataclass
class EmployeeChange:
    employee: Employee | None
    values: dict
    display: RiteVizorRosterChange


def _agency_matches(agencies: list[Agency]) -> dict[str, list[Agency]]:
    by_name = defaultdict(list)
    by_code = defaultdict(list)
    for agency in agencies:
        by_name[_key(agency.name)].append(agency)
        if agency.agency_code:
            by_code[_key(agency.agency_code)].append(agency)
    for name, code in {**AGENCY_CODES, **{_key(k): v for k, v in get_settings().ritevizor_agency_map.items()}}.items():
        if by_code[_key(code)]:
            by_name[name] = by_code[_key(code)]
        elif name not in AGENCY_CODES or code != AGENCY_CODES[name]:
            by_name[name] = []
    return by_name


def _review_reason(
    person: Staff, employee: Employee | None, email_matches: list[Employee], agency: Agency,
    known_names: set[str], profile_emails: set[str],
) -> str | None:
    if person.status not in {"ACTIVE", "ON_LEAVE"}:
        return "RiteVizor marks this person as inactive. Review their employment status separately."
    if _email_key(person.email) == TRAFFIC_EMAIL:
        return "This work email belongs to a shared mailbox."
    if len(email_matches) > 1 or any(match is not employee for match in email_matches):
        return "This work email matches another Clockit employee."
    if employee is None:
        if _name_key(person.full_name) in known_names:
            return "Another staff record has the same name. Confirm their identity first."
        return None

    if employee.temporary_access_ends_on is not None:
        return "This is a temporary Clockit account."
    if employee.ritevizor_id and employee.ritevizor_id != person.id:
        return "This employee is linked to a different RiteVizor staff ID."
    if not employee.is_active:
        return "This Clockit employee is inactive."
    if employee.agency_id and employee.agency_id != agency.id:
        return "This person is assigned to a different Clockit agency. Review the transfer separately."
    if employee.ritevizor_updated_at:
        last_sync = employee.ritevizor_updated_at
        if person.updated_at < last_sync.replace(tzinfo=last_sync.tzinfo or timezone.utc):
            return "This RiteVizor record is older than the last update."
    current_email, next_email = _email_key(employee.email), _email_key(person.email)
    if current_email != next_email and (
        employee.password_hash or employee.google_sub or current_email in profile_emails or next_email in profile_emails
    ):
        return "This email change affects a sign-in. Review the account before changing it."
    return None


def plan_staff(db: Session, people: list[Staff]) -> tuple[RiteVizorRosterPreview, list[EmployeeChange]]:
    agencies = _agency_matches(db.scalars(select(Agency).where(Agency.is_active.is_(True))).all())
    employees = db.scalars(select(Employee)).all()
    by_id = {employee.ritevizor_id: employee for employee in employees if employee.ritevizor_id}
    by_email = defaultdict(list)
    known_names = {_name_key(employee.name) for employee in employees}
    source_names = Counter(_name_key(person.full_name) for person in people if len(agencies.get(_key(person.company), [])) == 1)
    known_names.update(name for name, count in source_names.items() if count > 1)
    for employee in employees:
        if employee.email:
            by_email[_email_key(employee.email)].append(employee)
    profile_emails = {_email_key(email) for email in db.scalars(select(Profile.email))}
    excluded = Counter()
    unchanged = 0
    changes = []
    joined_on = today()

    for person in sorted(people, key=lambda row: row.id):
        matches = agencies.get(_key(person.company), [])
        if len(matches) != 1:
            excluded[person.company] += 1
            continue
        agency = matches[0]
        email = _email_key(person.email)
        email_matches = by_email[email]
        employee = by_id.get(person.id)
        if employee is None and len(email_matches) == 1:
            employee = email_matches[0]
        base = dict(source_id=person.id, name=person.full_name, email=email, agency=agency.name)
        reason = _review_reason(person, employee, email_matches, agency, known_names, profile_emails)
        if reason:
            changes.append(EmployeeChange(employee, {}, RiteVizorRosterChange(**base, action="review", reason=reason)))
            continue

        fields = {"name": person.full_name, "email": email}
        if person.title:
            fields["job_title"] = person.title
        changes_to_fields = {}
        for field, value in fields.items():
            old_value = getattr(employee, field, None)
            comparable_value = _email_key(old_value) if field == "email" else old_value
            if value != comparable_value:
                changes_to_fields[field] = RiteVizorFieldChange(before=old_value, after=value)
        values = {field: change.after for field, change in changes_to_fields.items()}
        if employee is None:
            action = "add"
            values.update(agency_id=agency.id, date_join=joined_on)
        elif changes_to_fields:
            action = "update"
        elif not employee.ritevizor_id:
            action = "link"
        else:
            unchanged += 1
            continue
        values.update(ritevizor_id=person.id, ritevizor_updated_at=person.updated_at)
        display = RiteVizorRosterChange(**base, action=action, fields=changes_to_fields)
        changes.append(EmployeeChange(employee, values, display))

    revision_data = [
        (change.display.model_dump(mode="json"), change.employee.id if change.employee else None, change.values)
        for change in changes
    ]
    encoded = json.dumps((len(people), unchanged, dict(excluded), revision_data), default=str, sort_keys=True).encode()
    preview = RiteVizorRosterPreview(
        revision=sha256(encoded).hexdigest(), total=len(people), unchanged=unchanged, excluded_companies=dict(excluded),
        changes=[change.display for change in changes],
    )
    return preview, changes


def sync_staff(db: Session, revision: str | None = None) -> RiteVizorRosterPreview:
    people = fetch_staff()
    if revision is not None and db.bind.dialect.name == "postgresql":
        # Block roster/account writes only while the reviewed plan is rechecked and applied.
        try:
            db.execute(text("LOCK TABLE agencies, employees, profiles IN SHARE ROW EXCLUSIVE MODE NOWAIT"))
        except OperationalError as exc:
            if getattr(exc.orig, "pgcode", None) != "55P03":
                raise
            db.rollback()
            raise HTTPException(409, "Another roster change is in progress. Try applying the preview again.") from None
    preview, changes = plan_staff(db, people)
    if revision is None:
        return preview
    if preview.revision != revision:
        raise HTTPException(409, "The directory or Clockit roster changed. Refresh the preview before applying it.")
    for change in changes:
        if not change.values:
            continue
        if change.employee is None:
            db.add(Employee(**change.values))
        else:
            for field, value in change.values.items():
                setattr(change.employee, field, value)
    db.commit()
    return preview

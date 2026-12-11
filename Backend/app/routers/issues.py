"""Email Clockit feedback to the rollout contacts."""

from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import Principal, get_principal
from ..services.issue_report_email import render_issue_email, reporting_brand
from ..services.mailer import send_email

router = APIRouter(prefix="/issues", tags=["issues"])
RECIPIENTS = (
    "blaise.mennia@interactivedigital.com.gh",
    "felix.sowah@interactivedigital.com.gh",
    "tools@interactivedigital.com.gh",
)
GENERAL_RECIPIENTS = (
    "marion.baddoo@interactivedigital.com.gh",
    "grace.ashong@interactivedigital.com.gh",
    "tools@interactivedigital.com.gh",
)
IssueCategory = Literal["general", "technical", "missed_scan", "late_arrival", "time_correction"]
ATTENDANCE_CATEGORIES = {
    "missed_scan": "Missed scan",
    "late_arrival": "Late arrival",
    "time_correction": "Time correction",
}


class IssueReport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    details: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]
    source: Literal["Dashboard", "Traffic workspace", "Mobile app"]
    category: IssueCategory = "technical"


class IssueOptions(BaseModel):
    attendance_available: bool


@router.get("/options", response_model=IssueOptions)
def issue_options(response: Response, _principal: Principal = Depends(get_principal)):
    response.headers["Cache-Control"] = "private, no-store"
    return IssueOptions(attendance_available=bool(GENERAL_RECIPIENTS))


@router.post("", status_code=status.HTTP_204_NO_CONTENT)
def report_issue(
    report: IssueReport, principal: Principal = Depends(get_principal), db: Session = Depends(get_db)
):
    if principal.profile is not None:
        reporter = principal.profile.full_name or "Dashboard user"
        email = principal.profile.email
    elif principal.employee is not None:
        reporter = principal.employee.name
        email = principal.employee.email
    else:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in to send an issue report.")

    settings = get_settings()
    attendance_category = ATTENDANCE_CATEGORIES.get(report.category)
    technical = report.category == "technical"

    reference = uuid4().hex[:10]
    brand = reporting_brand(db, principal)
    html, images = render_issue_email(
        reporter, email, report.source, report.details, reference, brand, settings.app_url,
        category=attendance_category, technical=technical,
    )
    fields = [
        f"Reported by: {reporter} ({email or 'no email on file'})",
        f"Source: {report.source}",
        f"Reference: {reference}",
    ]
    if brand.name:
        fields.append(f"Company: {brand.name}")
    title = "Clockit attendance request" if attendance_category else "Clockit technical / application issue" if technical else "Clockit issue report"
    category_label = attendance_category or ("Technical / application issue" if technical else "General issue / feedback")
    fields.append(f"Category: {category_label}")
    body = "\n".join([title, *fields, "", report.details])
    if not send_email(
        to=RECIPIENTS if technical else GENERAL_RECIPIENTS,
        subject=f"{title} — {category_label}",
        body=body,
        html=html,
        inline_images=images,
        local_sender="Clockit <tools@interactivedigital.com.gh>",
    ):
        detail = (
            "Clockit couldn’t send your attendance request. Try again."
            if attendance_category else "Clockit couldn’t send your report. Try again or contact Blaise directly."
        )
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            detail,
        )

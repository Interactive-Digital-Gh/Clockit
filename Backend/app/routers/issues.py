"""Email Clockit feedback to the rollout contacts."""

from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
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


class IssueReport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    details: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]
    source: Literal["Dashboard", "Traffic workspace", "Mobile app"]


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

    reference = uuid4().hex[:10]
    brand = reporting_brand(db, principal)
    html, images = render_issue_email(
        reporter, email, report.source, report.details, reference, brand, get_settings().app_url
    )
    fields = [
        f"Reported by: {reporter} ({email or 'no email on file'})",
        f"Source: {report.source}",
        f"Reference: {reference}",
    ]
    if brand.name:
        fields.append(f"Company: {brand.name}")
    body = "\n".join(["Clockit issue report", *fields, "", report.details])
    if not send_email(
        to=RECIPIENTS,
        subject=f"Clockit issue report — {report.source}",
        body=body,
        html=html,
        inline_images=images,
        local_sender="Clockit <tools@interactivedigital.com.gh>",
    ):
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            "Clockit couldn’t send your report. Try again or contact Blaise directly.",
        )

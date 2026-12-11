"""Clockit issue-report branding and email rendering."""

from dataclasses import dataclass
from html import escape
from io import BytesIO
from pathlib import Path
from urllib.parse import quote

from PIL import Image, ImageStat
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import Principal
from ..models import Agency, Employee

ASSETS = Path(__file__).resolve().parents[1] / "assets"
CLOCKIT_MARK = "clockit-mark@clockit.interactivedigital.com.gh"
COMPANY_MARK = "company-mark@clockit.interactivedigital.com.gh"
ID_DOMAINS = {"interactivedigital.com", "interactivedigital.com.gh"}


@dataclass(frozen=True)
class ReportBrand:
    name: str | None = None
    png: bytes | None = None


def reporting_brand(db: Session, principal: Principal) -> ReportBrand:
    employee = principal.employee
    if employee is None and principal.profile is not None:
        profile = principal.profile
        if profile.google_sub:
            employee = db.scalar(select(Employee).where(Employee.google_sub == profile.google_sub))
        if employee is None:
            matches = db.scalars(select(Employee).where(func.lower(Employee.email) == profile.email.lower()).limit(2)).all()
            employee = matches[0] if len(matches) == 1 else None

    if employee is not None and employee.agency is not None:
        agency = employee.agency
    else:
        email = principal.profile.email if principal.profile is not None else employee.email if employee else None
        domain = (email or "").rpartition("@")[2].casefold()
        if not domain:
            return ReportBrand()
        active = db.scalars(select(Agency).where(Agency.is_active.is_(True))).all()
        matches = [
            agency for agency in active
            if domain in {item.casefold() for item in agency.email_domains or []}
        ]
        agency = matches[0] if len(matches) == 1 else None
        if agency is None and domain in ID_DOMAINS:
            agency = next((item for item in active if item.agency_code == "ID-HQ"), None)
            if agency is None:
                return ReportBrand("Interactive Digital", (ASSETS / "interactive-digital-mark.png").read_bytes())

    if agency is None:
        return ReportBrand()
    if agency.agency_code == "ID-HQ":
        logo = agency.logo_png or (ASSETS / "interactive-digital-mark.png").read_bytes()
        return ReportBrand("Interactive Digital", logo)
    return ReportBrand(agency.name, agency.logo_png)


def _company_header(brand: ReportBrand) -> str:
    if brand.png:
        with Image.open(BytesIO(brand.png)) as image:
            mark = image.convert("RGBA")
            mark.thumbnail((120, 42))
            width, height = mark.size
            alpha = mark.getchannel("A")
            average = ImageStat.Stat(mark.convert("L"), mask=alpha).mean[0] if alpha.getbbox() else 0
        background = "#2B2422" if average >= 190 else "#ffffff"
        return (
            f'<td align="right" valign="middle" style="padding-left:12px;"><table role="presentation" '
            f'cellpadding="0" cellspacing="0" align="right"><tr><td bgcolor="{background}" '
            f'style="border-radius:8px;padding:8px 10px;"><img src="cid:{COMPANY_MARK}" '
            f'alt="{escape(brand.name or "Company logo")}" width="{width}" height="{height}" '
            'style="display:block;border:0;color:#9A4A58;font:12px Arial,sans-serif;"></td></tr></table></td>'
        )
    if brand.name:
        return (
            '<td align="right" valign="middle" style="padding-left:12px;color:#FFF7F4;'
            f'font:700 13px/18px Arial,sans-serif;">{escape(brand.name)}</td>'
        )
    return ""


def render_issue_email(
    reporter: str,
    email: str | None,
    source: str,
    details: str,
    reference: str,
    brand: ReportBrand,
    app_url: str,
    *,
    category: str | None = None,
    technical: bool = False,
) -> tuple[str, dict[str, bytes]]:
    images = {CLOCKIT_MARK: (ASSETS / "clockit-mark.png").read_bytes()}
    if brand.png:
        images[COMPANY_MARK] = brand.png

    reporter_email = "Email unavailable"
    if email:
        reporter_email = (
            f'<a href="mailto:{quote(email, safe="@.+_-")}" style="color:#9C1831;'
            f'text-decoration:underline;overflow-wrap:anywhere;">{escape(email)}</a>'
        )
    report_text = escape(details.replace("\r\n", "\n").replace("\r", "\n")).replace("\n", "<br>")
    dashboard = escape(app_url.rstrip("/") + "/dashboard")
    company_header = _company_header(brand)
    heading = "Attendance request" if category else "Technical / application issue" if technical else "New issue report"
    details_label = escape(category.upper()) if category else "TECHNICAL / APPLICATION ISSUE" if technical else "REPORT DETAILS"

    html = f"""<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Clockit issue report</title>
<style>
@media screen and (max-width:480px) {{
  .inset {{padding-left:22px!important;padding-right:22px!important}}
  .title {{font-size:38px!important;line-height:40px!important}}
  .stack {{display:block!important;width:auto!important;padding:0 0 14px!important}}
}}
</style></head>
<body style="margin:0;padding:0;background:#F2EDE6;color:#171412;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F2EDE6">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#FFFFFF"
  style="max-width:600px;border:1px solid #E4DAD0;border-radius:18px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;">
<tr><td bgcolor="#C8102E" height="7" style="line-height:7px;font-size:1px;">&nbsp;</td></tr>
<tr><td class="inset" bgcolor="#171412" style="padding:24px 32px 28px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td valign="middle"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td bgcolor="#FFFFFF" style="border-radius:10px;padding:5px 7px;">
        <img src="cid:{CLOCKIT_MARK}" alt="" width="26" height="36" style="display:block;border:0;">
      </td>
      <td style="padding-left:10px;color:#FFFFFF;font:700 22px/26px Arial,sans-serif;letter-spacing:-.7px;">
        Clock<span style="color:#FF8B98;">it</span>
      </td>
    </tr></table></td>{company_header}</tr>
  </table>
  <h1 class="title" style="color:#FFFFFF;font-size:46px;line-height:49px;letter-spacing:-2px;margin:26px 0 0;font-weight:700;">{heading}<span style="color:#FF657D;">.</span></h1>
</td></tr>
<tr><td class="inset" style="padding:28px 32px 25px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#FAF5EF"
    style="border-left:4px solid #C8102E;border-radius:0 11px 11px 0;table-layout:fixed;"><tr>
    <td style="padding:20px 19px;">
      <p style="margin:0 0 9px;color:#9C1831;font-size:11px;line-height:15px;font-weight:700;letter-spacing:1.3px;">{details_label}</p>
      <div style="font-size:17px;line-height:25px;color:#211916;overflow-wrap:anywhere;word-wrap:break-word;">{report_text}</div>
    </td>
  </tr></table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;table-layout:fixed;">
  <tr>
    <td class="stack" width="62%" valign="top" style="padding-right:16px;overflow-wrap:anywhere;word-wrap:break-word;">
      <p style="color:#64554D;font-size:11px;line-height:15px;font-weight:700;letter-spacing:1px;margin:0 0 5px;">REPORTED BY</p>
      <div style="font-weight:700;font-size:15px;line-height:21px;color:#211916;">{escape(reporter)}</div>
      <div style="font-size:13px;line-height:20px;color:#64554D;">{reporter_email}</div>
    </td>
    <td class="stack" valign="top">
      <p style="color:#64554D;font-size:11px;line-height:15px;font-weight:700;letter-spacing:1px;margin:0 0 5px;">SOURCE</p>
      <div style="font-weight:700;font-size:15px;line-height:21px;color:#211916;">{escape(source)}</div>
    </td>
  </tr></table>
</td></tr>
<tr><td class="inset" bgcolor="#FFF9F3" style="padding:16px 32px;border-top:1px solid #E4DAD0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td style="color:#64554D;font:13px/20px Arial,sans-serif;">Ref <span style="font-family:'Courier New',monospace;">{escape(reference)}</span></td>
    <td align="right" style="font:700 13px/20px Arial,sans-serif;padding-left:12px;">
      <a href="{dashboard}" style="color:#9C1831;text-decoration:underline;">Open Clockit &rarr;</a>
    </td>
  </tr></table>
</td></tr>
</table>
</td></tr></table>
</body></html>"""
    return html, images

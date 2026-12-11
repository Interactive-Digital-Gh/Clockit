import smtplib
import unittest
from email import policy
from email.mime.multipart import MIMEMultipart
from email.parser import BytesParser
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from app.deps import Principal, get_principal
from app.main import app
from app.routers import issues
from app.services import mailer
from app.services.mailer import _deliver
from app.services.issue_report_email import ASSETS, COMPANY_MARK, CLOCKIT_MARK, ReportBrand, render_issue_email, reporting_brand


class IssueReportTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.addCleanup(app.dependency_overrides.pop, get_principal, None)
        branding = patch.object(issues, "reporting_brand", return_value=ReportBrand())
        branding.start()
        self.addCleanup(branding.stop)

    def test_signed_in_report_uses_all_three_addresses(self):
        identities = [
            (
                Principal(type="admin", profile=SimpleNamespace(full_name="Dashboard Tester", email="dashboard@example.org")),
                "Traffic workspace",
                "dashboard@example.org",
            ),
            (
                Principal(type="employee", employee=SimpleNamespace(name="Mobile Tester", email="mobile@example.org")),
                "Mobile app",
                "mobile@example.org",
            ),
        ]
        for principal, source, sender in identities:
            with self.subTest(source=source), patch.object(issues, "send_email", return_value=True) as send:
                app.dependency_overrides[get_principal] = lambda: principal
                response = self.client.post("/issues", json={"details": "  Date picker failed.  ", "source": source})
                self.assertEqual(response.status_code, 204)
                self.assertEqual(send.call_args.kwargs["to"], (
                    "blaise.mennia@interactivedigital.com.gh",
                    "felix.sowah@interactivedigital.com.gh",
                    "tools@interactivedigital.com.gh",
                ))
                body = send.call_args.kwargs["body"]
                self.assertIn(sender, body)
                self.assertIn(source, body)
                self.assertTrue(body.endswith("Date picker failed."))
                reference = next(line.split(": ", 1)[1] for line in body.splitlines() if line.startswith("Reference: "))
                self.assertRegex(reference, r"^[0-9a-f]{10}$")
                self.assertNotIn(reference, send.call_args.kwargs["subject"])
                self.assertIn(reference, send.call_args.kwargs["html"])
                self.assertIn(CLOCKIT_MARK, send.call_args.kwargs["inline_images"])

    def test_sign_in_and_valid_details_are_required(self):
        payload = {"details": "Example", "source": "Dashboard"}
        with patch.object(issues, "send_email") as send:
            self.assertIn(self.client.post("/issues", json=payload).status_code, (401, 403))
            app.dependency_overrides[get_principal] = lambda: Principal(
                type="admin", profile=SimpleNamespace(full_name="Tester", email="tester@example.org")
            )
            self.assertEqual(self.client.post("/issues", json={**payload, "details": " "}).status_code, 422)
            self.assertEqual(self.client.post("/issues", json={**payload, "details": "x" * 3001}).status_code, 422)
            self.assertEqual(self.client.post("/issues", json={**payload, "to": "elsewhere@example.org"}).status_code, 422)
            send.assert_not_called()

    def test_mail_failure_is_reported_to_user(self):
        app.dependency_overrides[get_principal] = lambda: Principal(
            type="admin", profile=SimpleNamespace(full_name="Tester", email="tester@example.org")
        )
        with patch.object(issues, "send_email", return_value=False):
            response = self.client.post("/issues", json={"details": "Example", "source": "Dashboard"})
            self.assertEqual(response.status_code, 502)

    def test_confirmed_attendance_recipients_do_not_require_an_env_override(self):
        self.assertIn(self.client.get("/issues/options").status_code, (401, 403))
        app.dependency_overrides[get_principal] = lambda: Principal(
            type="admin", profile=SimpleNamespace(full_name="Tester", email="tester@example.org")
        )
        with patch.object(issues.get_settings(), "group_hr_email", ""), patch.object(issues, "send_email", return_value=True) as send:
            options = self.client.get("/issues/options")
            self.assertEqual(options.json(), {"attendance_available": True})
            self.assertIn("no-store", options.headers["cache-control"])
            response = self.client.post("/issues", json={
                "category": "time_correction", "details": "Shift details", "source": "Dashboard",
            })
            self.assertEqual(response.status_code, 204)
            self.assertEqual(send.call_args.kwargs["to"], issues.GENERAL_RECIPIENTS)

    def test_attendance_requests_go_to_confirmed_contacts(self):
        app.dependency_overrides[get_principal] = lambda: Principal(
            type="employee", employee=SimpleNamespace(name="Mobile Tester", email="mobile@example.org")
        )
        with patch.object(issues.get_settings(), "group_hr_email", "group.hr@example.org"):
            self.assertEqual(self.client.get("/issues/options").json(), {"attendance_available": True})
            cases = {"missed_scan": "Missed scan", "late_arrival": "Late arrival", "time_correction": "Time correction"}
            for category, label in cases.items():
                with self.subTest(category=category), patch.object(issues, "send_email", return_value=True) as send:
                    response = self.client.post("/issues", json={
                        "category": category, "details": "Shift details", "source": "Mobile app",
                    })
                    self.assertEqual(response.status_code, 204, response.text)
                    self.assertEqual(send.call_args.kwargs["to"], ("marion.baddoo@interactivedigital.com.gh", "grace.ashong@interactivedigital.com.gh", "tools@interactivedigital.com.gh"))
                    self.assertIn(label, send.call_args.kwargs["subject"])
                    self.assertIn("mobile@example.org", send.call_args.kwargs["body"])
                    self.assertIn(label.upper(), send.call_args.kwargs["html"])

    def test_general_and_technical_have_separate_recipients(self):
        for category, expected in [
            ("general", ("marion.baddoo@interactivedigital.com.gh", "grace.ashong@interactivedigital.com.gh", "tools@interactivedigital.com.gh")),
            ("technical", ("blaise.mennia@interactivedigital.com.gh", "felix.sowah@interactivedigital.com.gh", "tools@interactivedigital.com.gh")),
        ]:
            for source in ["Dashboard", "Mobile app"]:
                with self.subTest(category=category, source=source), patch.object(issues, "send_email", return_value=True) as send:
                    app.dependency_overrides[get_principal] = lambda: Principal(type="admin", profile=SimpleNamespace(full_name="Reporter", email="reporter@example.org"))
                    response = self.client.post("/issues", json={"category":category,"details":"Example report","source":source})
                    self.assertEqual(response.status_code,204,response.text)
                    self.assertEqual(send.call_args.kwargs["to"],expected)
                    if category == "technical":
                        self.assertIn("Technical / application issue",send.call_args.kwargs["subject"])
                        self.assertIn("TECHNICAL / APPLICATION ISSUE",send.call_args.kwargs["html"])



class IssueMailDeliveryTests(unittest.TestCase):
    def test_delivery_waits_for_every_recipient(self):
        mail = MIMEMultipart()
        relay = Mock()
        relay.mail.return_value = (250, b"accepted")
        relay.rcpt.side_effect = [(250, b"accepted"), (550, b"refused")]
        with self.assertRaises(smtplib.SMTPRecipientsRefused):
            _deliver(relay, mail, "Clockit <clockit@example.org>", issues.RECIPIENTS)
        relay.data.assert_not_called()

        relay.rcpt.side_effect = [(250, b"accepted")] * 3
        relay.data.return_value = (250, b"queued")
        _deliver(relay, mail, "Clockit <clockit@example.org>", issues.RECIPIENTS)
        relay.data.assert_called_once()


    def test_issue_reports_can_use_the_local_relay(self):
        with (
            patch.object(mailer.settings, "smtp_host", ""),
            patch.object(mailer.smtplib, "SMTP") as connector,
            patch.object(mailer, "_deliver") as deliver,
        ):
            self.assertFalse(mailer.send_email("reports@example.org", "Weekly", "Report"))
            connector.assert_not_called()
            self.assertTrue(mailer.send_email(
                issues.RECIPIENTS, "Clockit issue", "Example",
                local_sender="Clockit <tools@interactivedigital.com.gh>",
            ))
            connector.assert_called_once_with("127.0.0.1", 25, timeout=10)
            deliver.assert_called_once()


class IssueEmailDesignTests(unittest.TestCase):
    def test_authenticated_agency_overrides_email_domain_brand(self):
        uploaded_logo = (ASSETS / "clockit-mark.png").read_bytes()
        agency = SimpleNamespace(agency_code="RZ-AD", name="Rezultz Advertising", logo_png=uploaded_logo)
        employee = SimpleNamespace(agency=agency, email="employee@interactivedigital.com.gh")
        profile = SimpleNamespace(google_sub="linked-google", email=employee.email)
        db = Mock()
        db.scalar.return_value = employee
        self.assertEqual(reporting_brand(db, Principal(type="admin", profile=profile)),
                         ReportBrand(agency.name, uploaded_logo))

        employee.agency = SimpleNamespace(agency_code="ID-HQ", logo_png=None)
        self.assertEqual(reporting_brand(db, Principal(type="employee", employee=employee)),
                         ReportBrand("Interactive Digital", (ASSETS / "interactive-digital-mark.png").read_bytes()))

    def test_html_and_inline_images_are_safe_and_packaged_with_text_fallback(self):
        brand = ReportBrand("Interactive Digital", (ASSETS / "interactive-digital-mark.png").read_bytes())
        app_url = "https://clockit.interactivedigital.com.gh"
        html, images = render_issue_email(
            "<Name>", "staff@example.org", "Dashboard", "Test <script> & details\nNext line", "ab50b571ec", brand, app_url,
        )
        self.assertIn("&lt;script&gt; &amp; details<br>Next line", html)
        self.assertNotIn("<script>", html)
        self.assertIn("ab50b571ec", html)
        self.assertIn('href="mailto:staff@example.org"', html)

        with (
            patch.object(mailer.settings, "smtp_host", ""),
            patch.object(mailer.smtplib, "SMTP") as _connector,
            patch.object(mailer, "_deliver") as deliver,
        ):
            self.assertTrue(mailer.send_email(
                issues.RECIPIENTS, "Clockit issue report", "Text fallback",
                html=html, inline_images=images, local_sender="tools@example.org",
            ))
            deliver.assert_called_once()
        message = BytesParser(policy=policy.default).parsebytes(deliver.call_args.args[1].as_bytes())
        self.assertEqual([part.get_content_type() for part in message.iter_parts()],
                         ["text/plain", "multipart/related"])
        self.assertEqual(message.get_body(preferencelist=("plain",)).get_content(), "Text fallback")
        embedded = list(message.iter_parts())[1]
        self.assertEqual(embedded.get_body(preferencelist=("html",)).get_content(), html)
        for image in list(embedded.iter_parts())[1:]:
            content_id = image["Content-ID"].strip("<>")
            self.assertIn(f"cid:{content_id}", html)
            self.assertEqual(image.get_content_disposition(), "inline")
            self.assertEqual(image.get_payload(decode=True), images[content_id])
        self.assertEqual(set(images), {CLOCKIT_MARK, COMPANY_MARK})

        fallback, fallback_images = render_issue_email(
            "Name", None, "Dashboard", "Details", "test", ReportBrand(), app_url
        )
        self.assertNotIn(COMPANY_MARK, fallback)
        self.assertEqual(set(fallback_images), {CLOCKIT_MARK})

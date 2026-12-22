"""Personal-email accounts through invitation, setup, sign-in and expiry."""

import unittest
from datetime import timedelta
from unittest.mock import patch
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import DefaultClause, MetaData, create_engine, event, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import get_db
from app.main import app
from app.models import Agency, Employee, Profile, StaffWorkDay
from app.security import TYPE_ADMIN, create_access_token
from app.services.attendance import today


@compiles(JSONB, "sqlite")
def _test_json(_type, _compiler, **_kwargs):
    return "JSON"


class TemporaryStaffTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})

        @event.listens_for(engine, "connect")
        def add_defaults(connection, _):
            connection.create_function("gen_random_uuid", 0, lambda: uuid4().hex)
            connection.execute("PRAGMA foreign_keys = ON")

        schema = MetaData()
        for model in (Agency, Profile, Employee, StaffWorkDay):
            table = model.__table__.to_metadata(schema)
            if "id" in table.c:
                table.c.id.server_default = DefaultClause(text("(gen_random_uuid())"))
            if "created_at" in table.c:
                table.c.created_at.server_default = DefaultClause(text("CURRENT_TIMESTAMP"))
        schema.create_all(engine)
        self.addCleanup(engine.dispose)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        app.dependency_overrides[get_db] = lambda: self.db
        self.addCleanup(app.dependency_overrides.pop, get_db)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.mail = self.enterContext(patch("app.services.temporary_staff.send_email", return_value=True))

        agency = Agency(name="Test agency")
        accounts = [Profile(email=f"{role}@example.org", role=role) for role in ("hr", "it", "front_desk")]
        self.db.add_all([agency, *accounts])
        self.db.commit()
        self.headers = {account.role: self.bearer(create_access_token(str(account.id), TYPE_ADMIN)) for account in accounts}
        self.details = {
            "name": "Test Intern",
            "email": "Personal@Example.org",
            "agency_id": str(agency.id),
            "employment_type": "Intern",
            "access_ends_on": str(today()),
        }
        self.password = "first passphrase for Clockit"

    @staticmethod
    def bearer(token):
        return {"Authorization": "Bearer " + token}

    def invite(self, role="hr"):
        return self.client.post("/employees/temporary", headers=self.headers[role], json=self.details)

    def invitation_password(self):
        return self.mail.call_args.args[2].split("One-time setup password: ", 1)[1].splitlines()[0]

    def setup(self, code):
        return self.client.post("/auth/temporary/setup", json={
            "email": self.details["email"], "temporary_password": code, "new_password": self.password,
        })

    def login(self, path, password):
        return self.client.post(path, json={"email": self.details["email"], "password": password})

    def refresh(self, tokens):
        return self.client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]})

    def test_personal_email_setup_and_password_change_on_both_clients(self):
        response = self.invite()
        self.assertEqual(response.status_code, 201, response.text)
        record = response.json()["employee"]
        self.assertTrue(response.json()["invitation_sent"])
        self.assertEqual(record["temporary_account_status"], "pending")
        self.assertEqual(self.mail.call_args.args[0], "personal@example.org")
        code = self.invitation_password()
        self.assertNotIn(code, response.text)
        web, mobile = "/auth/login/password", "/auth/login/password/employee"
        for path in (web, mobile):
            self.assertEqual(self.login(path, code).status_code, 401)
        self.assertEqual(self.setup(code).status_code, 204)
        self.assertEqual(self.setup(code).status_code, 400)

        sessions = []
        for path in (web, mobile):
            response = self.login(path, self.password)
            self.assertEqual(response.status_code, 200, response.text)
            tokens = response.json()
            self.assertEqual(self.refresh(tokens).status_code, 200)
            sessions.append(tokens)
        web_headers = self.bearer(sessions[0]["access_token"])
        profile = self.client.get("/auth/me", headers=web_headers).json()
        self.assertEqual(profile["role"], "employee")
        self.assertEqual(self.client.get("/employees", headers=web_headers).status_code, 403)
        mobile_profile = self.client.get("/auth/me", headers=self.bearer(sessions[1]["access_token"])).json()
        self.assertEqual(mobile_profile["id"], record["id"])

        replacement = "replacement Clockit passphrase"
        response = self.client.post("/auth/temporary/password", headers=web_headers, json={
            "current_password": self.password, "new_password": replacement,
        })
        self.assertEqual(response.status_code, 204, response.text)
        for path, old in zip((web, mobile), sessions, strict=True):
            self.assertEqual(self.client.get("/auth/me", headers=self.bearer(old["access_token"])).status_code, 401)
            self.assertEqual(self.refresh(old).status_code, 401)
            self.assertEqual(self.login(path, self.password).status_code, 401)
            current = self.login(path, replacement)
            self.assertEqual(current.status_code, 200, current.text)
            with patch("app.services.attendance.today", return_value=today() + timedelta(days=1)):
                self.assertEqual(self.login(path, replacement).status_code, 401)
                self.assertEqual(self.refresh(current.json()).status_code, 401)
                headers = self.bearer(current.json()["access_token"])
                self.assertEqual(self.client.get("/auth/me", headers=headers).status_code, 401)

    def test_hr_can_retry_delivery_but_cannot_duplicate_or_bypass_setup(self):
        self.details.update(name="Test Security Officer", employment_type="Security Officer")
        self.assertEqual(self.invite("front_desk").status_code, 403)
        self.mail.assert_not_called()
        self.mail.return_value = False
        response = self.invite("it")
        self.assertEqual(response.status_code, 201, response.text)
        self.assertFalse(response.json()["invitation_sent"])
        self.assertEqual(response.json()["employee"]["employment_type"], "Security Officer")
        employee_id = response.json()["employee"]["id"]
        first_code = self.invitation_password()
        self.assertEqual(self.invite().status_code, 409)

        identity = {"sub": "new-google-account", "name": self.details["name"], "email": "personal@example.org"}
        with patch("app.routers.auth.verify_google_id_token", return_value=identity):
            for account in ("admin", "employee"):
                self.assertEqual(self.client.post(f"/auth/google/{account}", json={"id_token": "stub"}).status_code, 403)

        profile = self.db.scalar(select(Profile).where(Profile.temporary_employee_id == UUID(employee_id)))
        for path, payload in (
            (f"/employees/{employee_id}/password", {"password": self.password}),
            (f"/profiles/{profile.id}/password", {"password": self.password}),
            (f"/profiles/{profile.id}/role", {"role": "hr"}),
        ):
            self.assertGreaterEqual(self.client.patch(path, headers=self.headers["it"], json=payload).status_code, 400)

        self.mail.return_value = True
        retry = f"/employees/{employee_id}/temporary-invitation"
        response = self.client.post(retry, headers=self.headers["hr"])
        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(response.json()["invitation_sent"])
        self.assertIn("Your placement type is Security Officer.", self.mail.call_args.args[2])
        second_code = self.invitation_password()
        self.assertEqual(self.setup(first_code).status_code, 400)
        self.assertEqual(self.setup(second_code).status_code, 204)
        self.assertEqual(self.client.post(retry, headers=self.headers["hr"]).status_code, 409)

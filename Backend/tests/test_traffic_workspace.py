"""HR planning permissions, staffing assignments, and attendance reconciliation."""
import unittest
from io import BytesIO
from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import DefaultClause, MetaData, create_engine, event, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import get_db
from app.main import app
from app.models import ALL_ROLES, Agency, AttendanceRecord, AttendanceSession, Employee, Profile, StaffWorkDay, TrafficDelegation
from app.routers import reports
from app.security import TYPE_ADMIN, TYPE_EMPLOYEE, create_access_token
from app.services import traffic
from app.services.report_email import build_report, send_report


@compiles(JSONB, "sqlite")
def _test_json(_type, _compiler, **_kwargs):
    return "JSON"


class TrafficWorkspaceTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})

        @event.listens_for(engine, "connect")
        def add_uuid_default(connection, _):
            connection.create_function("gen_random_uuid", 0, lambda: uuid4().hex)

        schema = MetaData()
        for model in (Agency, Employee, Profile, AttendanceRecord, AttendanceSession, StaffWorkDay, TrafficDelegation):
            copied = model.__table__.to_metadata(schema)
            if "id" in copied.c and copied.c.id.server_default is not None:
                copied.c.id.server_default = DefaultClause(text("(gen_random_uuid())"))
            if "created_at" in copied.c:
                copied.c.created_at.server_default = DefaultClause(text("CURRENT_TIMESTAMP"))
        schema.create_all(engine)
        self.addCleanup(engine.dispose)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        app.dependency_overrides[get_db] = lambda: self.db
        self.addCleanup(app.dependency_overrides.pop, get_db)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

        self.hq = self.new(Agency, name="ID HQ", agency_code="ID-HQ")
        self.field = self.new(Agency, name="ID Field", agency_code="ID-REM")
        self.other = self.new(Agency, name="Company Two", agency_code="OTHER")
        self.admin = self.new(Profile, email="blaise.mennia@interactivedigital.com.gh", role="it")
        self.hr = self.new(Profile, email="hr@example.org", role="hr")
        self.member = self.new(Profile, email="employee@example.org", role="employee")
        mapping = patch.object(traffic.get_settings(), "id_traffic_agency_ids", (self.hq.id, self.field.id))
        mapping.start()
        self.addCleanup(mapping.stop)
        self.day = date(2026, 11, 23)
        self.when = datetime(2026, 11, 23, 8, 0, tzinfo=timezone.utc)
        for name, agency in [("ID Arrival", self.hq), ("ID Field Staff", self.field), ("Outside Staff", self.other), ("Unassigned Staff", None)]:
            employee = self.new(Employee, name=name, agency=agency)
            self.record(employee, self.when)
            self.record(employee, self.when - timedelta(days=1))
        transferred = self.new(Employee, name="New ID Employee", agency=self.hq, agency_assigned_at=self.when)
        self.record(transferred, self.when - timedelta(days=1))
        self.db.commit()

    def new(self, cls, **kwargs):
        item = cls(id=uuid4(), **kwargs)
        self.db.add(item)
        self.db.flush()
        return item

    def record(self, employee, when):
        self.new(AttendanceRecord, employee_id=employee.id, date=when.date(), clock_in_time=when)

    def headers(self, profile):
        return {"Authorization": "Bearer " + create_access_token(str(profile.id), TYPE_ADMIN, {"role": profile.role})}

    def get(self, path, profile):
        return self.client.get(path, headers=self.headers(profile))

    def test_security_officer_shift_keeps_check_ins_and_clock_out_on_the_original_day(self):
        from app.services import attendance

        officer = self.new(Employee, name="Test Officer", employment_type="Security Officer", agency=self.hq,
                           temporary_access_ends_on=self.day + timedelta(days=2))
        self.db.commit()
        pattern_path = f"/schedules/{officer.id}/pattern"
        version = self.get(f"/schedules/{officer.id}/week/{self.day}", self.hr).json()["version"]
        pattern = {"starts_on": str(self.day), "weeks": [["office"] * 7], "shift_hours": {"start": "18:00", "end": "05:00"}}
        result = self.client.put(pattern_path, headers=self.headers(self.hr), json={"version": version, "pattern": pattern})
        self.assertEqual(result.status_code, 422, result.text)
        pattern["shift_hours"]["end"] = "06:00"
        result = self.client.put(pattern_path, headers=self.headers(self.hr), json={"version": version, "pattern": pattern})
        self.assertEqual(result.status_code, 204, result.text)
        self.db.refresh(officer)

        shift_start = self.when.replace(hour=18)
        with patch.object(attendance, "datetime") as clock:
            clock.now.return_value = shift_start + timedelta(minutes=5)
            record = attendance.clock_in(self.db, officer.id, location_verified=True, verification_source="office_qr")
            record_id = record.id
            self.assertEqual(record.status, "present")
            self.assertTrue(attendance.is_late(shift_start + timedelta(minutes=6), shift_start))
            self.assertEqual(record.shift_check_ins, [])
            with self.assertRaises(attendance.ClockInConflict):
                attendance.clock_in(self.db, officer.id, shift_check_in=True)

            clock.now.return_value = shift_start + timedelta(hours=2)
            attendance.clock_in(self.db, officer.id, shift_check_in=True, verification_source="off_site")
            attendance.clock_in(self.db, officer.id, shift_check_in=True, verification_source="office_qr")
            self.assertEqual(len(record.shift_check_ins), 1)
            self.assertEqual(record.shift_check_ins[0]["verification_source"], "off_site")

            clock.now.return_value = shift_start + timedelta(hours=6)
            self.assertEqual(attendance.current_record(self.db, officer.id).id, record_id)
            attendance.clock_in(self.db, officer.id, shift_check_in=True, location_verified=True, verification_source="office_qr")
            self.assertEqual(len(record.shift_check_ins), 2)
            self.assertEqual(record.shift_check_ins[1]["verification_source"], "office_qr")

            clock.now.return_value = shift_start + timedelta(hours=12, minutes=5)
            result = attendance.clock_out(self.db, officer.id)
            self.assertEqual(result.id, record_id)
            self.assertEqual(result.date, self.day)
            self.assertEqual(float(result.total_hours), 12)
            self.assertEqual(len(result.sessions), 1)

    def test_hr_can_schedule_employees_but_only_user_managers_can_set_their_password(self):
        employee = self.new(Employee, name="Agency employee", email="agency.employee@example.org",
                            agency=self.other, password_hash="existing-hash")
        hr = self.new(Profile, role="hr", email="hr.manager@example.org")
        super_admin = self.new(Profile, role="super_admin", email="super.admin@example.org")
        self.db.commit()
        week_path = f"/schedules/{employee.id}/week/{self.day}"
        week = self.get(week_path, hr)
        self.assertEqual(week.status_code, 200, week.text)
        change = {"day": str(self.day), "location": "off_site", "revision": 0}
        saved = self.client.patch(week_path, headers=self.headers(hr),
                                  json={"version": week.json()["version"], "days": [change]})
        self.assertEqual(saved.status_code, 204, saved.text)
        self.assertEqual(self.get(week_path, hr).json()["days"][0]["assignment"], "off_site")

        path = f"/employees/{employee.id}/password"
        with patch("app.routers.employees.hash_password", return_value="updated-hash") as hash_password:
            for profile in (hr, self.member, self.hr):
                response = self.client.patch(path, headers=self.headers(profile), json={"password": "test-password"})
                self.assertEqual(response.status_code, 403, response.text)
            hash_password.assert_not_called()
            self.db.refresh(employee)
            self.assertEqual(employee.password_hash, "existing-hash")
            for profile in (self.admin, super_admin):
                response = self.client.patch(path, headers=self.headers(profile), json={"password": "test-password"})
                self.assertEqual(response.status_code, 204, response.text)
            self.db.refresh(employee)
            self.assertEqual(employee.password_hash, "updated-hash")

    def test_hr_planning_roster_and_exports_are_scoped_to_id(self):
        assigned = self.client.patch(f"/profiles/{self.member.id}/role", headers=self.headers(self.admin), json={"role": "hr"})
        self.assertEqual(assigned.status_code, 200, assigned.text)
        path = f"/traffic/day?day={self.day}&agency_id={self.other.id}"
        day = self.get(path, self.member)
        self.assertEqual(day.status_code, 200, day.text)
        self.assertEqual(day.json(), self.get(path, self.hr).json())
        rows = day.json()["employees"]
        self.assertEqual({r["name"] for r in rows}, {"ID Arrival", "ID Field Staff", "New ID Employee"})
        self.assertTrue(all("clock_in_public_ip" not in r for r in rows))
        summary_url = f"/traffic/report/summary?date_from={self.day}&date_to={self.day}"
        summary = self.get(summary_url, self.member)
        self.assertEqual(summary.status_code, 200, summary.text)
        self.assertIn("no-store", summary.headers["cache-control"])
        self.assertEqual(summary.json()["clock_ins"], 2)
        self.assertEqual({row["name"] for row in summary.json()["employees"]}, {row["name"] for row in rows})
        self.assertEqual(self.get(summary_url, self.admin).status_code, 403)
        for fmt in ("pdf", "csv"):
            url = f"/traffic/report?date_from={self.day}&date_to={self.day}&format={fmt}"
            results = [self.get(url, p) for p in (self.member, self.hr)]
            for response in results:
                self.assertEqual(response.status_code, 200, response.content[:50])
                self.assertIn("no-store", response.headers["cache-control"])
            if fmt == "csv":
                self.assertEqual(results[0].content, results[1].content)
                self.assertIn("ID Field Staff", results[0].text)
                self.assertNotIn("Outside Staff", results[0].text)
            else:
                self.assertTrue(all(r.content.startswith(b"%PDF") for r in results))
        report = build_report(self.db, self.day, self.day, agency_ids=traffic.agency_ids(self.db))
        self.assertEqual(sum(report.prev_bands), 2)
        self.assertEqual(report.total_records, 2)

    def test_assignment_and_revocation_use_current_role(self):
        day = f"/traffic/day?day={self.day}"
        for path in (day, "/traffic/logo", f"/traffic/report?date_from={self.day}&date_to={self.day}&format=csv"):
            self.assertEqual(self.get(path, self.admin).status_code, 403)
        self.assertEqual(self.get("/profiles/me", self.admin).json()["role"], "it")

        member_headers = self.headers(self.member)
        admin_headers = self.headers(self.admin)
        role_path = f"/profiles/{self.member.id}/role"
        self.assertEqual(self.client.get(day, headers=member_headers).status_code, 403)
        self.assertEqual(self.client.patch(role_path, headers=member_headers, json={"role": "hr"}).status_code, 403)
        retired = self.client.patch(role_path, headers=admin_headers, json={"role": "traffic"})
        self.assertEqual(retired.status_code, 422)
        assigned = self.client.patch(role_path, headers=admin_headers, json={"role": "hr"})
        self.assertEqual(assigned.status_code, 200, assigned.text)
        self.assertEqual(assigned.json()["role"], "hr")
        self.assertEqual(self.client.get("/profiles/me", headers=member_headers).json()["role"], "hr")
        self.assertEqual(self.client.get(day, headers=member_headers).status_code, 200)
        self.assertEqual(self.client.get("/reports/overview", headers=member_headers).status_code, 200)
        employee = self.db.scalar(select(Employee).where(Employee.name == "ID Arrival"))
        employee.email = self.member.email
        self.db.commit()
        personal = self.client.get("/attendance/my", headers=member_headers)
        self.assertEqual(personal.status_code, 200, personal.text)
        self.assertTrue(personal.json())
        self.assertEqual({row["employee_id"] for row in personal.json()}, {str(employee.id)})
        self.assertEqual(self.client.get("/attendance/my/today", headers=member_headers).status_code, 200)

        hr_headers = self.headers(self.member)
        revoked = self.client.patch(role_path, headers=admin_headers, json={"role": "employee"})
        self.assertEqual(revoked.status_code, 200, revoked.text)
        self.assertEqual(self.client.get(day, headers=hr_headers).status_code, 403)

        self.hr.role = "employee"
        self.db.commit()
        self.assertEqual(self.get(day, self.hr).status_code, 403)

    def test_staff_assignment_and_reconciliation_in_the_daily_roster_and_reports(self):
        employee = self.db.scalar(select(Employee).where(Employee.name == "New ID Employee"))
        path = f"/traffic/day/{self.day}/employees/{employee.id}"
        headers = self.headers(self.hr)
        plan = {"revision": 0, "planned_location": "client_program", "assignment_detail": "Airport launch"}
        response = self.client.put(path, headers=headers, json=plan)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["revision"], 1)
        self.assertEqual(self.client.put(path, headers=headers, json=plan).status_code, 409)

        report = build_report(self.db, self.day, self.day, agency_ids=traffic.agency_ids(self.db))
        summary = next(item for item in report.employees if item.name == employee.name)
        self.assertEqual(report.absent_days(summary), 1)
        check = next(row for row in report.locations if row["employee_id"] == str(employee.id))
        self.assertEqual(check["check"], "No clock-in")
        roster = self.get(f"/traffic/day?day={self.day}", self.hr).json()["employees"]
        self.assertEqual(next(row for row in roster if row["id"] == str(employee.id))["schedule_check"], check["check"])

        edited = {**plan, "revision": 1, "reconciled_location": "off_site", "reconciliation_note": "Confirmed by project lead"}
        response = self.client.put(path, headers=headers, json=edited)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.db.get(StaffWorkDay, (employee.id, self.day)).updated_by, self.hr.id)

        roster = self.get(f"/traffic/day?day={self.day}", self.hr).json()["employees"]
        row = next(item for item in roster if item["id"] == str(employee.id))
        self.assertEqual(row["planned"], "Client program (Airport launch)")
        self.assertEqual(row["work_day"]["reconciled_location"], "off_site")
        self.assertEqual(row["schedule_check"], "Reconciled: Off-site")
        self.assertEqual(row["location"], "No clock-in")
        self.assertIsNone(row["clock_in"])
        report = build_report(self.db, self.day, self.day, agency_ids=traffic.agency_ids(self.db))
        summary = next(item for item in report.employees if item.name == employee.name)
        self.assertEqual(report.absent_days(summary), 0)
        self.assertEqual(report.total_records, 2)
        exported = self.get(f"/traffic/report?date_from={self.day}&date_to={self.day}&format=csv", self.hr)
        self.assertIn("Client program (Airport launch),No clock-in,Reconciled: Off-site", exported.text)
        preview = self.get(f"/traffic/report/summary?date_from={self.day}&date_to={self.day}", self.hr)
        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertEqual(preview.json()["reconciled_days"], 1)
        self.assertEqual(preview.json()["missing_days"], 0)

        cleared = self.client.put(path, headers=headers, json={"revision": 2})
        self.assertEqual(cleared.status_code, 200, cleared.text)
        self.assertIsNone(cleared.json()["reconciled_location"])
        self.assertIsNone(cleared.json()["planned_location"])

    def test_staff_assignment_rejects_outside_roster_and_invalid_edits(self):
        outside = self.db.scalar(select(Employee).where(Employee.name == "Outside Staff"))
        employee = self.db.scalar(select(Employee).where(Employee.name == "New ID Employee"))
        path = f"/traffic/day/{self.day}/employees/{employee.id}"
        headers = self.headers(self.hr)
        plan = {"revision": 0, "planned_location": "home"}
        self.assertEqual(self.client.put(path, headers=self.headers(self.member), json=plan).status_code, 403)
        self.assertEqual(self.client.put(f"/traffic/day/{self.day}/employees/{outside.id}", headers=headers, json=plan).status_code, 404)
        previous_day = self.day - timedelta(days=1)
        self.assertEqual(self.client.put(f"/traffic/day/{previous_day}/employees/{employee.id}", headers=headers, json=plan).status_code, 404)
        self.assertEqual(self.client.put(path, headers=headers, json={**plan, "planned_location": "client_program"}).status_code, 422)
        self.assertEqual(self.client.put(path, headers=headers, json={**plan, "reconciled_location": "home"}).status_code, 422)
        tomorrow = date.today() + timedelta(days=1)
        future = f"/traffic/day/{tomorrow}/employees/{employee.id}"
        self.assertEqual(self.client.put(future, headers=headers, json={**plan, "reconciled_location": "home", "reconciliation_note": "Confirmed"}).status_code, 422)
        self.assertEqual(self.client.put(future, headers=headers, json=plan).status_code, 200)

    def test_hr_planner_clocks_in_on_their_own_record(self):
        employee = self.new(Employee, name="HR Planner", agency=self.hq, email=self.hr.email)
        self.db.commit()
        headers = self.headers(self.hr)
        arrival = self.client.post("/attendance/my/clock-in", headers=headers, json={})
        self.assertEqual(arrival.status_code, 200, arrival.text)
        self.assertEqual(arrival.json()["employee_id"], str(employee.id))
        self.assertIsNone(arrival.json()["clock_out_time"])

    @patch("app.services.attendance.datetime")
    def test_hr_and_front_desk_can_record_earlier_arrivals_with_session_audits(self, clock):
        employee = self.new(Employee, name="Staff", email=self.member.email)
        front_desk = self.new(Profile, email="front.desk@example.org", role="front_desk")
        self.db.commit()
        clock.now.return_value = self.when.replace(hour=14)
        path = "/attendance/employees/clock-in"
        body = {"employee_id": str(employee.id), "reason": "  Arrival confirmed by reception  ",
                "clock_in_time": "2026-11-23T09:15:00+01:00"}
        result = self.client.post(path, headers=self.headers(self.hr), json=body)
        self.assertEqual(result.status_code, 201, result.text)
        record = result.json()
        self.assertEqual(record["status"], "present")
        self.assertEqual(record["clock_in_time"], "2026-11-23T08:15:00")
        session, = record["sessions"]
        self.assertEqual(session["clock_in_time"], record["clock_in_time"])
        self.assertEqual(session["verification_source"], "hr_assisted")
        self.assertFalse(session["location_verified"])
        self.assertEqual(session["clocked_in_by"], self.hr.email)
        self.assertEqual(session["clock_in_reason"], body["reason"].strip())
        self.assertTrue(session["created_at"])
        self.assertNotEqual(session["created_at"], session["clock_in_time"])
        front_desk_headers = self.headers(front_desk)
        self.assertEqual(self.client.post(path, headers=front_desk_headers, json=body).status_code, 409)

        # SQLite reads UTC timestamps back without an offset.
        clock.now.return_value = self.when.replace(hour=15, tzinfo=None)
        departure = self.client.post("/attendance/my/clock-out", headers=self.headers(self.member))
        self.assertEqual(departure.status_code, 200, departure.text)
        self.assertEqual(departure.json()["total_hours"], 6.75)

        clock.now.return_value = self.when.replace(hour=17)
        body["clock_in_time"] = "2026-11-23T14:59:00Z"
        self.assertEqual(self.client.post(path, headers=front_desk_headers, json=body).status_code, 409)
        body["clock_in_time"] = "2026-11-23T15:30:00Z"
        body["reason"] = "  Phone battery died  "
        second = self.client.post(path, headers=front_desk_headers, json=body)
        self.assertEqual(second.status_code, 201, second.text)
        self.assertEqual(second.json()["clock_in_time"], record["clock_in_time"])
        self.assertEqual(second.json()["status"], "present")
        sessions = sorted(second.json()["sessions"], key=lambda item: item["clock_in_time"])
        self.assertEqual(len(sessions), 2)
        first_visit, second_visit = sessions
        self.assertEqual(first_visit["id"], session["id"])
        self.assertEqual(first_visit["clocked_in_by"], self.hr.email)
        self.assertEqual(first_visit["clock_in_reason"], session["clock_in_reason"])
        self.assertEqual(second_visit["clock_in_time"], "2026-11-23T15:30:00")
        self.assertEqual(second_visit["verification_source"], "front_desk_assisted")
        self.assertFalse(second_visit["location_verified"])
        self.assertEqual(second_visit["clocked_in_by"], front_desk.email)
        self.assertEqual(second_visit["clock_in_reason"], "Phone battery died")

    @patch("app.services.attendance.datetime")
    def test_assisted_clock_in_requires_an_eligible_role_a_reason_and_a_valid_time_today(self, clock):
        employee = self.new(Employee, name="Staff")
        front_desk = self.new(Profile, email="front.desk@example.org", role="front_desk")
        self.db.commit()
        clock.now.return_value = self.when.replace(hour=14)
        path = "/attendance/employees/clock-in"
        body = {"employee_id": str(employee.id), "reason": "Phone issue"}
        for profile in (self.member, self.admin):
            result = self.client.post(path, headers=self.headers(profile), json={**body, "clock_in_time": self.when.isoformat()})
            self.assertEqual(result.status_code, 403)
        for profile in (self.hr, front_desk):
            headers = self.headers(profile)
            for invalid in ("2026-11-23T14:01:00Z", "2026-11-22T08:00:00Z", "2026-11-23T08:00:00", "invalid"):
                with self.subTest(role=profile.role, time=invalid):
                    result = self.client.post(path, headers=headers, json={**body, "clock_in_time": invalid})
                    self.assertEqual(result.status_code, 422, result.text)
            for invalid_body in ({"employee_id": str(employee.id)}, {**body, "reason": "  "}):
                self.assertEqual(self.client.post(path, headers=headers, json=invalid_body).status_code, 422)
        self.assertFalse(employee.attendance)
        result = self.client.post(path, headers=self.headers(front_desk), json=body)
        self.assertEqual(result.status_code, 201, result.text)
        self.assertEqual(result.json()["clock_in_time"], "2026-11-23T14:00:00")
        self.assertEqual(result.json()["status"], "late")

    @patch("app.services.attendance.datetime")
    def test_staff_clock_in_ignores_custom_arrival_times(self, clock):
        clock.now.return_value = self.when.replace(hour=14)
        employee = self.new(Employee, name="Staff", email=self.member.email)
        self.db.commit()
        mobile = {"Authorization": "Bearer " + create_access_token(str(employee.id), TYPE_EMPLOYEE)}
        for endpoint, headers in [("/attendance/my/clock-in", self.headers(self.member)), ("/attendance/clock-in", mobile)]:
            now = clock.now.return_value
            response = self.client.post(endpoint, headers=headers, json={"clock_in_time": now.replace(hour=8).isoformat()})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["clock_in_time"], now.replace(tzinfo=None).isoformat())
            self.assertEqual(response.json()["status"], "late")
            clock.now.return_value += timedelta(days=1)

    def test_staff_can_clock_in_on_office_and_home_days_then_save_a_location_note(self):
        employee = self.new(
            Employee, name="Pilot staff", email=self.member.email, agency=self.hq,
            work_schedule={"starts_on": str(self.day), "weeks": [["office", "remote", "off", "off", "off", "off", "off"]]},
        )
        self.db.commit()
        web = self.headers(self.member)
        mobile = {"Authorization": "Bearer " + create_access_token(str(employee.id), TYPE_EMPLOYEE)}
        with patch("app.services.attendance.datetime") as clock:
            clock.now.return_value = self.when.replace(tzinfo=None)
            at_offsite = self.client.post("/attendance/my/clock-in", headers=web, json={})
            self.assertEqual(at_offsite.status_code, 200, at_offsite.text)
            office_record = at_offsite.json()
            self.assertFalse(office_record["location_verified"])
            self.assertTrue(office_record["work_location_note_required"])
            self.assertIsNone(office_record["work_location_note"])
            self.assertIsNone(office_record["clock_out_time"])
            roster = self.get(f"/traffic/day?day={self.day}", self.hr).json()["employees"]
            row = next(row for row in roster if row["id"] == str(employee.id))
            self.assertTrue(row["work_location_note_required"])
            self.assertIsNone(row["work_location_note"])

            clock.now.return_value += timedelta(hours=1)
            for endpoint, headers in [("/attendance/my/clock-out", web), ("/attendance/clock-out", mobile)]:
                blocked = self.client.post(endpoint, headers=headers)
                self.assertEqual(blocked.status_code, 422, blocked.text)
            self.assertIsNone(self.get("/attendance/my/today", self.member).json()["clock_out_time"])
            path = f"/attendance/records/{office_record['id']}/work-location-note"
            self.assertEqual(self.client.put(path, headers=web, json={"note": "   "}).status_code, 422)
            self.assertEqual(self.client.put(path, headers=mobile, json={"note": "Working from home today"}).status_code, 204)
            self.assertEqual(self.client.post("/attendance/my/clock-out", headers=web).status_code, 200)
            self.assertEqual(self.client.put(path, headers=web, json={"note": None}).status_code, 422)

            clock.now.return_value = self.when.replace(tzinfo=None) + timedelta(days=1)
            remote_day = clock.now.return_value.date()
            arrival = self.client.post("/attendance/clock-in", headers=mobile, json={})
            self.assertEqual(arrival.status_code, 200, arrival.text)
            record = arrival.json()
            self.assertEqual(record["status"], "present")
            self.assertFalse(record["work_location_note_required"])
            self.assertIsNone(record["work_location_note"])

            path = f"/attendance/records/{record['id']}/work-location-note"
            note = "Working from home while waiting for a repair"
            result = self.client.put(path, headers=mobile, json={"note": f"  {note}  "})
            self.assertEqual(result.status_code, 204, result.text)
            self.assertEqual(self.client.put(path, headers=web, json={"note": "x" * 501}).status_code, 422)
            self.assertEqual(self.client.put(path, headers=self.headers(self.hr), json={"note": None}).status_code, 404)

            personal = self.get("/attendance/my/today", self.member).json()
            self.assertEqual(personal["work_location_note"], note)
            self.assertEqual(personal["clock_in_time"], record["clock_in_time"])
            self.assertIsNone(personal["late_reason"])
            roster = self.get(f"/traffic/day?day={remote_day}", self.hr).json()["employees"]
            row = next(row for row in roster if row["id"] == str(employee.id))
            self.assertEqual(row["work_location_note"], note)
            self.assertIsNone(row["work_day"]["reconciled_location"])

            self.assertEqual(self.client.put(path, headers=web, json={"note": None}).status_code, 204)
            history = self.client.get("/attendance/me/history", headers=mobile).json()
            self.assertIsNone(history[0]["work_location_note"])
            self.assertEqual(self.client.post("/attendance/clock-out", headers=mobile).status_code, 200)

    def test_dated_office_assignment_requires_a_note_on_unverified_reentry(self):
        employee = self.new(
            Employee, name="Pilot staff", email=self.member.email, agency=self.hq,
            work_schedule={"starts_on": str(self.day), "weeks": [["remote"] * 7]},
        )
        override = StaffWorkDay(employee_id=employee.id, day=self.day, planned_location="office",
                                updated_at=self.when, revision=1)
        self.db.add(override)
        self.db.commit()
        headers = self.headers(self.member)
        with patch("app.services.attendance.datetime") as clock, patch("app.routers.attendance._current_qr_autorotate") as qr:
            clock.now.return_value = self.when.replace(tzinfo=None)
            qr.return_value.token = "valid"
            first = self.client.post("/attendance/my/clock-in", headers=headers, json={"qr_token": "valid"})
            self.assertEqual(first.status_code, 200, first.text)
            self.assertTrue(first.json()["location_verified"])
            self.assertFalse(first.json()["work_location_note_required"])
            retry = self.client.post("/attendance/my/clock-in", headers=headers, json={})
            self.assertFalse(retry.json()["work_location_note_required"])
            self.assertEqual(len(retry.json()["sessions"]), 1)
            self.assertEqual(self.client.post("/attendance/my/clock-out", headers=headers).status_code, 200)

            clock.now.return_value += timedelta(hours=1)
            second = self.client.post("/attendance/my/clock-in", headers=headers, json={})
            self.assertEqual(second.status_code, 200, second.text)
            self.assertEqual(second.json()["id"], first.json()["id"])
            self.assertEqual(len(second.json()["sessions"]), 2)
            self.assertTrue(second.json()["work_location_note_required"])
            override.planned_location = "home"
            self.db.commit()
            self.assertTrue(self.get("/attendance/my/today", self.member).json()["work_location_note_required"])

    def test_personal_attendance_follows_the_employee_across_role_changes(self):
        weeks = [["office", "remote", "off_site", "office", "remote", "off", "off"]]
        employee = self.new(Employee, name="Team member", email=self.member.email, agency=self.hq,
                            work_schedule={"starts_on": str(self.day), "weeks": weeks})
        for index, role in enumerate(ALL_ROLES):
            with self.subTest(role=role), patch("app.services.attendance.datetime") as clock:
                self.member.role = role
                self.db.commit()
                # SQLite returns timestamps without tzinfo. Use its UTC representation for the test clock.
                start = self.when.replace(tzinfo=None) + timedelta(days=index)
                clock.now.return_value = start
                headers = self.headers(self.member)
                self.assertEqual(self.get("/attendance/my/schedule", self.member).json()["work_schedule"]["weeks"], weeks)
                arrival = self.client.post("/attendance/my/clock-in", headers=headers, json={})
                self.assertEqual(arrival.status_code, 200, arrival.text)
                self.assertEqual(arrival.json()["employee_id"], str(employee.id))
                self.assertEqual(self.get("/attendance/my/today", self.member).json()["id"], arrival.json()["id"])
                if arrival.json()["work_location_note_required"]:
                    path = f"/attendance/records/{arrival.json()['id']}/work-location-note"
                    self.assertEqual(self.client.put(path, headers=headers, json={"note": "Working remotely"}).status_code, 204)
                clock.now.return_value = start + timedelta(hours=2)
                departure = self.client.post("/attendance/my/clock-out", headers=headers)
                self.assertEqual(departure.status_code, 200, departure.text)
                self.assertIsNotNone(departure.json()["clock_out_time"])
                history = self.get("/attendance/my", self.member).json()
                self.assertEqual(len(history), index + 1)
                self.assertEqual({row["employee_id"] for row in history}, {str(employee.id)})

    def test_temporary_handover_limits_staff_dates_and_permissions(self):
        employee = self.db.scalar(select(Employee).where(Employee.name == "ID Arrival"))
        employee.email = self.member.email
        outsider = self.new(Profile, email="outside@example.org", role="employee")
        self.db.scalar(select(Employee).where(Employee.name == "Outside Staff")).email = outsider.email
        self.db.commit()
        path = "/traffic/delegations"
        owner_headers = self.headers(self.hr)
        staff_headers = self.headers(self.member)
        end = self.day + timedelta(days=1)
        details = {"staff_email": self.member.email, "start_date": self.day.isoformat(), "end_date": end.isoformat()}

        with patch("app.routers.traffic.today", return_value=self.day - timedelta(days=1)):
            self.assertEqual(self.client.post(path, headers=owner_headers, json={**details, "staff_email": outsider.email}).status_code, 422)
            created = self.client.post(path, headers=owner_headers, json=details)
            self.assertEqual(created.status_code, 201, created.text)
            self.assertEqual(self.client.post(path, headers=owner_headers, json=details).status_code, 409)
        with patch("app.services.traffic.today", return_value=self.day - timedelta(days=1)):
            self.assertEqual(self.get(f"/traffic/day?day={self.day}", self.member).status_code, 403)

        with patch("app.services.traffic.today", return_value=self.day), patch("app.routers.traffic.today", return_value=self.day):
            profile = self.get("/profiles/me", self.member).json()
            self.assertEqual(profile["role"], "employee")
            self.assertEqual(profile["traffic_coverage"], {"start_date": self.day.isoformat(), "end_date": end.isoformat()})
            self.assertEqual(self.get(path, self.hr).json(), [created.json()])
            self.assertEqual(self.client.post(path, headers=staff_headers, json=details).status_code, 403)
            outside_day = self.day - timedelta(days=1)
            self.assertEqual(self.get(f"/traffic/day?day={outside_day}", self.member).status_code, 403)
            self.assertEqual(self.get(f"/traffic/day?day={self.day}", self.member).status_code, 200)
            week_path = f"/schedules/{employee.id}/week/{self.day}"
            week = self.get(week_path, self.member).json()
            self.assertEqual([d["day"] for d in week["days"]], [str(self.day), str(end)])
            self.assertFalse(week["can_repeat"])
            self.assertEqual(self.client.put(f"/schedules/{employee.id}/pattern", headers=staff_headers, json={
                "version": week["version"], "pattern": {"starts_on": str(self.day), "weeks": [["office"] * 7]},
            }).status_code, 403)
            self.assertEqual(self.client.patch(week_path, headers=staff_headers, json={
                "version": week["version"], "days": [{"day": str(end + timedelta(days=1)), "location": "home", "revision": 0}],
            }).status_code, 403)
            self.assertEqual(self.client.put(
                f"/traffic/day/{self.day}/employees/{employee.id}", headers=staff_headers,
                json={"revision": 0, "planned_location": "home"},
            ).status_code, 200)
            self.assertEqual(self.db.get(StaffWorkDay, (employee.id, self.day)).updated_by, self.member.id)
            self.assertEqual(self.get("/reports/overview", self.member).status_code, 403)
            report = self.get(f"/traffic/report?date_from={outside_day}&date_to={self.day}&format=csv", self.member)
            self.assertEqual(report.status_code, 403)
            self.assertEqual(self.get(f"/traffic/report/summary?date_from={outside_day}&date_to={self.day}", self.member).status_code, 403)
            self.assertEqual(self.get(f"/traffic/report/summary?date_from={self.day}&date_to={self.day}", self.member).status_code, 200)
            with patch("app.services.report_email._band_counts") as comparison:
                report = self.get(f"/traffic/report?date_from={self.day}&date_to={self.day}&format=pdf", self.member)
                self.assertEqual(report.status_code, 200, report.content[:50])
                comparison.assert_not_called()

        with patch("app.services.traffic.today", return_value=end + timedelta(days=1)):
            self.assertIsNone(self.get("/profiles/me", self.member).json()["traffic_coverage"])
        revoked = self.client.delete(f"{path}/{created.json()['id']}", headers=owner_headers)
        self.assertEqual(revoked.status_code, 204)
        with patch("app.services.traffic.today", return_value=self.day):
            self.assertEqual(self.get(f"/traffic/day?day={self.day}", self.member).status_code, 403)

    def test_offsite_exception_over_a_rotation_and_atomic_conflict(self):
        employee = self.db.scalar(select(Employee).where(Employee.name == "ID Arrival"))
        employee.email = self.member.email
        self.db.commit()
        week_path = f"/schedules/{employee.id}/week/{self.day}"
        pattern_path = f"/schedules/{employee.id}/pattern"
        headers = self.headers(self.hr)
        before = self.get(week_path, self.hr).json()
        self.assertTrue(before["can_repeat"])
        self.assertEqual(self.get(week_path, self.member).status_code, 403)
        outside = self.db.scalar(select(Employee).where(Employee.name == "Outside Staff"))
        outside_week = f"/schedules/{outside.id}/week/{self.day}"
        self.assertEqual(self.get(outside_week, self.hr).status_code, 200)
        self.assertEqual(self.get(outside_week + "?traffic_workspace=true", self.hr).status_code, 404)

        home = ["remote"] * 5 + ["off"] * 2
        office = ["office"] * 5 + ["off"] * 2
        body = {"pattern": {"starts_on": str(self.day), "weeks": [home] + [office] * 4},
                "version": before["version"]}
        self.assertEqual(self.client.put(pattern_path, headers=headers, json=body).status_code, 204)
        self.assertEqual(self.client.put(pattern_path, headers=headers, json=body).status_code, 409)
        week = self.get(week_path, self.admin).json()
        monday = {"day": str(self.day), "location": "off_site", "revision": 0}
        def change(*days):
            return self.client.patch(week_path, headers=self.headers(self.admin),
                                     json={"version": week["version"], "days": days})
        self.assertEqual(change(monday).status_code, 204)
        tuesday = {**monday, "day": str(self.day + timedelta(days=1))}
        self.assertEqual(change(tuesday, monday).status_code, 409)
        self.assertIsNone(self.get(week_path, self.admin).json()["days"][1]["assignment"])
        self.assertEqual(self.get("/attendance/my/schedule", self.member).json()["assignments"],
                         {str(self.day): "off_site"})
        self.assertEqual(self.get(f"/employees/{employee.id}", self.admin).json()["assignments"],
                         {str(self.day): "off_site"})

        def roster(day):
            rows = self.get(f"/traffic/day?day={day}", self.hr).json()["employees"]
            return next(row for row in rows if row["id"] == str(employee.id))
        self.assertEqual(roster(self.day)["planned"], "Off-site")
        self.assertEqual(roster(self.day)["repeat_label"], "Every 5 weeks")
        self.assertEqual(roster(self.day + timedelta(weeks=1))["planned"], "Office")
        self.assertEqual(roster(self.day + timedelta(weeks=5))["planned"], "Public holiday: Boxing Day (observed)")
        self.assertEqual(roster(self.day + timedelta(weeks=5, days=1))["planned"], "Remote")
        holiday_week = self.get(f"/schedules/{employee.id}/week/2026-12-28", self.admin).json()
        self.assertEqual(holiday_week["days"][0]["regular"], "remote")
        self.assertEqual(holiday_week["days"][0]["public_holiday"], "Boxing Day (observed)")
        calendar = self.get("/attendance/my/schedule", self.member).json()["public_holidays"]
        self.assertEqual(calendar["2026-12-28"], "Boxing Day (observed)")
        report = build_report(self.db, self.day, self.day, agency_ids=traffic.agency_ids(self.db))
        self.assertEqual(next(row["planned"] for row in report.locations if row["employee_id"] == str(employee.id)), "Off-site")
        self.assertEqual(change({**monday, "location": None, "revision": 1}).status_code, 204)
        self.assertEqual(roster(self.day)["planned"], "Remote")
        shoot = {**body, "version": week["version"], "pattern": {
            "starts_on": str(self.day), "weeks": [["off_site"] * 5 + ["off"] * 2, office, office],
        }}
        self.assertEqual(self.client.put(pattern_path, headers=headers, json=shoot).status_code, 204)
        self.assertEqual(roster(self.day + timedelta(weeks=3))["planned"], "Off-site")
        self.assertEqual(self.client.put(pattern_path, headers=self.headers(self.admin), json={
            "version": week["version"], "pattern": None,
        }).status_code, 409)

    def test_planning_mapping_does_not_restrict_hr_attendance_email(self):
        self.member.role = "hr"
        self.db.commit()
        for profile in (self.hr, self.member):
            with patch("app.services.report_email.send_email", return_value=True) as mail:
                self.assertTrue(send_report(self.db, profile.email, self.day, self.day))
                self.assertIn("ID Arrival", mail.call_args.kwargs["html"])
                self.assertIn("Outside Staff", mail.call_args.kwargs["html"])
                self.assertIn(b"Outside Staff", mail.call_args.kwargs["attachments"][1][1])
        self.hq.is_active = False
        self.db.commit()
        self.assertEqual(self.get(f"/traffic/day?day={self.day}", self.member).status_code, 409)

    def test_shared_mailbox_stays_staff_and_is_excluded_from_report_delivery(self):
        mailbox = self.new(Profile, role="employee", email=traffic.TRAFFIC_EMAIL.upper())
        self.db.commit()
        assigned = self.client.patch(f"/profiles/{mailbox.id}/role", headers=self.headers(self.admin),
                                     json={"role": "hr"})
        self.assertEqual(assigned.status_code, 422)
        self.assertEqual(self.get(f"/traffic/day?day={self.day}", mailbox).status_code, 403)
        with patch("app.services.report_email.send_email") as mail:
            self.assertFalse(send_report(self.db, mailbox.email, self.day, self.day))
            mail.assert_not_called()
        with patch.object(reports.settings, "report_email_key", "scheduled-test"), patch.object(reports, "send_report", return_value=True):
            result = self.client.post("/reports/email/weekly", headers={"x-report-key": "scheduled-test"})
        self.assertEqual(result.status_code, 200)
        self.assertCountEqual([r["to"] for r in result.json()], [self.hr.email, self.admin.email])

    def test_removing_hr_revokes_handovers_permanently(self):
        employee = self.db.scalar(select(Employee).where(Employee.name == "ID Arrival"))
        employee.email = self.member.email
        handover = self.new(TrafficDelegation, owner_id=self.hr.id, delegate_id=self.member.id,
                            start_date=self.day, end_date=self.day)
        self.db.commit()
        role_path = f"/profiles/{self.hr.id}/role"
        roster = f"/traffic/day?day={self.day}"
        with patch("app.services.traffic.today", return_value=self.day):
            self.assertEqual(self.get(roster, self.member).status_code, 200)
            for role in ("employee", "hr"):
                updated = self.client.patch(role_path, headers=self.headers(self.admin), json={"role": role})
                self.assertEqual(updated.status_code, 200)
                self.assertEqual(self.get(roster, self.member).status_code, 403)
        self.assertIsNotNone(handover.revoked_at)

    def test_agency_logos_can_be_managed_independently(self):
        def image_bytes(color, size=(400, 120)):
            with BytesIO() as buffer:
                Image.new("RGBA", size, color).save(buffer, "PNG")
                return buffer.getvalue()

        def upload(agency, image, profile=None):
            return self.client.put(f"/agencies/{agency.id}/logo", headers=self.headers(profile or self.admin), content=image)

        id_path = f"/agencies/{self.hq.id}/logo"
        other_path = f"/agencies/{self.other.id}/logo"
        self.assertEqual(self.get("/traffic/logo", self.hr).status_code, 204)

        other = upload(self.other, image_bytes("green"))
        self.assertEqual(other.status_code, 200)
        self.assertEqual(self.get("/traffic/logo", self.hr).status_code, 204)
        first = upload(self.hq, image_bytes("red"))
        self.assertEqual(first.status_code, 200)
        self.assertIsNotNone(first.json()["logo_version"])
        self.assertNotIn("logo_png", first.json())

        logo = self.get("/traffic/logo", self.hr)
        self.assertEqual(logo.content, self.get(id_path, self.admin).content)
        self.assertNotEqual(logo.content, self.get(other_path, self.admin).content)
        self.assertEqual(logo.headers["content-type"], "image/png")
        with Image.open(BytesIO(logo.content)) as resized:
            self.assertEqual(resized.size, (256, 77))

        self.assertEqual(upload(self.hq, b"<svg/>").status_code, 422)
        self.assertEqual(upload(self.hq, image_bytes("red", (4097, 1))).status_code, 422)
        self.assertEqual(upload(self.hq, b"x" * (1024 * 1024 + 1)).status_code, 413)
        self.assertEqual(upload(self.hq, image_bytes("blue"), self.member).status_code, 403)
        self.assertEqual(self.get(other_path, self.hr).status_code, 200)
        self.assertEqual(self.get(id_path, self.admin).content, logo.content)

        replacement = upload(self.hq, image_bytes("blue"))
        self.assertEqual(replacement.status_code, 200)
        self.assertNotEqual(replacement.json()["logo_version"], first.json()["logo_version"])
        self.assertNotEqual(self.get("/traffic/logo", self.hr).content, logo.content)
        self.assertEqual(self.client.delete(id_path, headers=self.headers(self.member)).status_code, 403)
        removed = self.client.delete(id_path, headers=self.headers(self.admin))
        self.assertEqual(removed.status_code, 200)
        self.assertIsNone(removed.json()["logo_version"])
        self.assertEqual(self.get("/traffic/logo", self.hr).status_code, 204)
        self.assertEqual(self.get(other_path, self.admin).status_code, 200)

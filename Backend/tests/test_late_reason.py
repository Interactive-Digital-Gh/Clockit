import unittest
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import MetaData, create_engine
from sqlalchemy.orm import Session

from app.models import AttendanceRecord, Employee
from app.routers import attendance
from app.schemas import LateReasonUpdate


class LateReasonTests(unittest.TestCase):
    def test_only_an_employees_own_late_record_can_be_updated(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        metadata = MetaData()
        Employee.__table__.to_metadata(metadata)
        table = AttendanceRecord.__table__.to_metadata(metadata)
        # Supply the UUID and timestamp explicitly in place of Postgres defaults.
        table.c.id.server_default = None
        table.c.created_at.server_default = None
        table.create(engine)
        owner, other = uuid.uuid4(), uuid.uuid4()
        now = datetime.now(timezone.utc)
        with Session(engine) as db:
            def record(employee_id, status):
                return AttendanceRecord(id=uuid.uuid4(), employee_id=employee_id, status=status,
                                        date=now.date(), clock_in_time=now, created_at=now)

            late = record(owner, "late")
            on_time = record(owner, "present")
            on_time.date -= timedelta(days=1)
            someone_else = record(other, "late")
            db.add_all([late, on_time, someone_else])
            db.commit()
            original_time = late.clock_in_time
            self.assertIsNone(late.late_reason)

            with patch.object(attendance, "profile_employee", return_value=SimpleNamespace(id=owner)):
                reason = LateReasonUpdate(reason="  Train delay  ")
                for row in [on_time, someone_else]:
                    with self.assertRaises(HTTPException) as error:
                        attendance.save_my_late_reason(row.id, reason, db, None)
                    self.assertEqual(error.exception.status_code, 404)
                    self.assertIsNone(row.late_reason)
                for _ in range(2):
                    attendance.save_my_late_reason(late.id, reason, db, None)
                    self.assertEqual(late.late_reason, "Train delay")
                    self.assertEqual(late.clock_in_time, original_time)
                    self.assertEqual(late.status, "late")

    def test_blank_and_oversize_submissions_are_rejected(self):
        for reason in ["  ", "x" * 501]:
            with self.assertRaises(ValidationError):
                LateReasonUpdate(reason=reason)

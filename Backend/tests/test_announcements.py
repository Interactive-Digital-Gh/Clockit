import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.deps import get_current_admin
from app.main import app
from app.models import AdminNotification


class AnnouncementAvailabilityTests(unittest.TestCase):
    def setUp(self):
        self.db = Mock(spec=Session)
        self.admin = SimpleNamespace(id=uuid4(), role="hr", email="hr@example.org", has_google=True, has_password=False)
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_admin] = lambda: self.admin
        self.addCleanup(app.dependency_overrides.pop, get_current_admin)
        self.addCleanup(app.dependency_overrides.pop, get_db)
        self.now = datetime.now(timezone.utc)
        self.pending = AdminNotification(id=uuid4(), title="Scheduled update", body="Details",
                                        created_by=self.admin.email, created_at=self.now,
                                        scheduled_for=self.now, status="scheduled")
        self.db.scalars.return_value.all.return_value = [self.pending]

    def test_pause_blocks_new_and_scheduled_delivery_but_allows_history_and_cancel(self):
        with (
            patch.object(get_settings(), "announcements_enabled", False),
            patch("app.main._poll_scheduled_notifications") as poll,
            patch("app.routers.notifications.dispatch_notification") as dispatch,
            TestClient(app) as client,
        ):
            history = client.get("/notifications/history").json()
            self.assertFalse(history["sending_enabled"])
            self.assertEqual(history["announcements"][0]["id"], str(self.pending.id))
            for scheduled_for in (None, (self.now + timedelta(days=1)).isoformat()):
                response = client.post("/notifications", json={
                    "title": "Update", "body": "Details", "scheduled_for": scheduled_for,
                })
                self.assertEqual(response.status_code, 503)
            self.db.add.assert_not_called()
            self.db.commit.assert_not_called()
            dispatch.assert_not_called()
            poll.assert_not_called()

            self.db.get.return_value = self.pending
            self.assertEqual(client.delete(f"/notifications/{self.pending.id}").status_code, 204)
            self.assertEqual(self.pending.status, "canceled")

    def test_profile_exposes_availability_without_reading_announcement_history(self):
        with patch("app.routers.profiles.active_coverage", return_value=None), TestClient(app) as client:
            for enabled in (False, True):
                with self.subTest(enabled=enabled), patch.object(get_settings(), "announcements_enabled", enabled):
                    response = client.get("/profiles/me")
                    self.assertEqual(response.status_code, 200, response.text)
                    self.assertEqual(response.json()["announcements_enabled"], enabled)
            self.db.scalars.assert_not_called()

    def test_enabling_restores_the_scheduler_and_keeps_history_admin_only(self):
        with (
            patch.object(get_settings(), "announcements_enabled", True),
            patch("app.main._poll_scheduled_notifications") as poll,
            TestClient(app) as client,
        ):
            poll.assert_called_once()
            self.assertTrue(client.get("/notifications/history").json()["sending_enabled"])
            self.admin.role = "employee"
            self.assertEqual(client.get("/notifications/history").status_code, 403)

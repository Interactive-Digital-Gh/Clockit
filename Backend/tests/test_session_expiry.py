import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock, patch
from uuid import uuid4

from fastapi import HTTPException

from app import security
from app.config import Settings
from app.models import Profile
from app.routers.auth import refresh
from app.schemas import RefreshRequest


class SessionExpiryTests(unittest.TestCase):
    def refresh_from(self, elapsed):
        signed_in = datetime.now(timezone.utc) - elapsed
        account = Profile(id=uuid4(), email="staff@example.org", role="employee")
        with patch.object(security, "datetime", wraps=datetime) as clock:
            clock.now.return_value = signed_in
            token = security.create_refresh_token(str(account.id), security.TYPE_ADMIN)
        db = Mock()
        db.get.return_value = account
        issued = refresh(RefreshRequest(refresh_token=token), db)
        return security.decode_token(issued.access_token), security.decode_refresh_token(token)

    def test_fixed_deadline_from_sign_in(self):
        days = Settings.model_fields["refresh_token_expire_days"].default
        self.assertEqual(days, 90)
        with patch.object(security.settings, "refresh_token_expire_days", days):
            for age in (timedelta(days=1), timedelta(days=89, hours=23, minutes=59)):
                with self.subTest(age=age):
                    access, session = self.refresh_from(age)
                    self.assertEqual(session["exp"] - session["iat"], 90 * 86400)
                    self.assertLessEqual(access["exp"], session["exp"])
                    self.assertLessEqual(access["exp"] - access["iat"], security.settings.access_token_expire_minutes * 60)
                    self.assertEqual(access["role"], "employee")
            with self.assertRaises(HTTPException) as expired:
                self.refresh_from(timedelta(days=90, seconds=2))
            self.assertEqual(expired.exception.status_code, 401)

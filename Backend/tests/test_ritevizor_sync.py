"""Exercise staff refresh through the same preview and apply routes used by HR."""

import json
import unittest
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch
from uuid import uuid4

from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import DefaultClause, MetaData, create_engine, event, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.config import get_settings
from app.database import get_db
from app.main import app
from app.models import Agency, Employee, Profile
from app.security import TYPE_ADMIN, create_access_token
from app.services.ritevizor import STAFF_URL, Staff, fetch_staff


@compiles(JSONB, "sqlite")
def _test_json(_type, _compiler, **_kwargs):
    return "JSON"


def staff(source_id, email, name="Directory Person", **overrides):
    values = dict(id=source_id, full_name=name, email=email, title="Designer", company="Interactive Digital",
                  status="ACTIVE", is_active=True, updated_at=datetime(2026, 12, 22, tzinfo=timezone.utc))
    return Staff.model_validate({**values, **overrides})


class RiteVizorSyncTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})

        @event.listens_for(engine, "connect")
        def add_defaults(connection, _):
            connection.create_function("gen_random_uuid", 0, lambda: uuid4().hex)

        schema = MetaData()
        for model in (Agency, Employee, Profile):
            table = model.__table__.to_metadata(schema)
            table.c.id.server_default = DefaultClause(text("(gen_random_uuid())"))
            if "created_at" in table.c:
                table.c.created_at.server_default = DefaultClause(text("CURRENT_TIMESTAMP"))
        schema.create_all(engine)
        self.addCleanup(engine.dispose)
        self.db = self.enterContext(Session(engine))
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        app.dependency_overrides[get_db] = lambda: self.db
        self.addCleanup(app.dependency_overrides.pop, get_db)
        self.fetch = self.enterContext(patch("app.services.ritevizor.fetch_staff"))

        self.agency = Agency(name="Interactive Digital HQ", agency_code="ID-HQ")
        roles = [Profile(email=f"{role}@example.org", role=role) for role in ("hr", "it", "front_desk")]
        self.db.add_all([self.agency, *roles])
        self.db.commit()
        self.headers = {profile.role: {"Authorization": "Bearer " + create_access_token(str(profile.id), TYPE_ADMIN)} for profile in roles}

    def preview(self, role="hr"):
        return self.client.post("/employees/ritevizor/preview", headers=self.headers[role])

    def apply(self, revision, role="it"):
        return self.client.post("/employees/ritevizor/apply", headers=self.headers[role], json={"revision": revision})

    def test_links_existing_staff_adds_new_staff_and_refreshes_unbound_email(self):
        existing = Employee(name="Original Name", email="employee@example.org", agency=self.agency)
        self.db.add(existing)
        self.db.commit()
        original_id = existing.id
        self.fetch.return_value = [staff("staff-1", existing.email), staff("staff-2", "new@example.org", "New Person")]

        self.assertEqual(self.preview("front_desk").status_code, 403)
        self.assertEqual(self.apply("a" * 64, "front_desk").status_code, 403)
        self.fetch.assert_not_called()
        preview = self.preview().json()
        self.assertEqual([row["action"] for row in preview["changes"]], ["update", "add"])
        self.assertEqual(self.db.get(Employee, original_id).name, "Original Name")
        self.assertIsNone(self.db.get(Employee, original_id).ritevizor_id)
        self.assertEqual(self.apply(preview["revision"]).status_code, 200)
        self.db.refresh(existing)
        self.assertEqual(existing.id, original_id)
        self.assertEqual(existing.ritevizor_id, "staff-1")
        self.assertEqual(existing.name, "Directory Person")
        new = self.db.scalar(select(Employee).where(Employee.ritevizor_id == "staff-2"))
        self.assertEqual(new.email, "new@example.org")
        self.assertIsNotNone(new.date_join)
        self.assertEqual(self.preview().json()["unchanged"], 2)

        self.fetch.return_value[0] = staff("staff-1", "updated@example.org")
        preview = self.preview().json()
        self.assertEqual(preview["changes"][0]["fields"]["email"]["after"], "updated@example.org")
        self.assertEqual(self.apply(preview["revision"]).status_code, 200)
        self.db.refresh(existing)
        self.assertEqual(existing.email, "updated@example.org")

    def test_credential_changes_ambiguous_people_and_unmapped_companies_are_not_applied(self):
        linked = Employee(name="Linked Account", email="login@example.org", google_sub="test-linked", ritevizor_id="linked", agency=self.agency)
        temporary = Employee(name="Temporary Staff", email="temporary@example.org", temporary_access_ends_on=datetime.now(timezone.utc).date(), agency=self.agency)
        self.db.add_all([linked, temporary])
        self.db.commit()
        self.fetch.return_value = [
            staff("linked", "new-login@example.org", "Linked Account"),
            staff("temp", "temporary@example.org", "Temporary Staff"),
            staff("possible-duplicate", "another-email@example.org", "Temporary Staff"),
            staff("another-company", "other@example.org", "Another Employee", company="Unassigned Company"),
        ]
        preview = self.preview().json()
        self.assertEqual(preview["excluded_companies"], {"Unassigned Company": 1})
        self.assertEqual([row["action"] for row in preview["changes"]], ["review"] * 3)
        self.assertEqual(self.apply(preview["revision"]).status_code, 200)
        self.assertEqual(self.db.get(Employee, linked.id).email, "login@example.org")
        self.assertIsNone(self.db.get(Employee, temporary.id).ritevizor_id)
        self.assertEqual(len(self.db.scalars(select(Employee)).all()), 2)

    def test_apply_rejects_changed_preview(self):
        self.fetch.return_value = [staff("staff-1", "directory@example.org")]
        revision = self.preview().json()["revision"]
        self.fetch.return_value = [staff("staff-1", "directory@example.org", "Changed Name")]
        self.assertEqual(self.apply(revision).status_code, 409)
        self.assertEqual(self.db.scalars(select(Employee)).all(), [])


class RiteVizorSourceTests(unittest.TestCase):
    def test_only_complete_and_unique_directory_is_accepted(self):
        person = staff("staff-1", "directory@example.org").model_dump(mode="json")
        response = MagicMock()
        response.status_code = 200
        response.__enter__.return_value = response
        transport = MagicMock()
        transport.__enter__.return_value = transport
        transport.get.return_value = response
        with patch.object(get_settings(), "ritevizor_api_key", SecretStr("fixture")), patch("app.services.ritevizor.requests.Session", return_value=transport):
            for rows, total in (([person], 1), ([person], 2), ([person, person], 2)):
                response.iter_content.return_value = [json.dumps({"page": 1, "page_size": 500, "total": total, "people": rows}).encode()]
                if total == 1:
                    self.assertEqual(fetch_staff()[0].id, "staff-1")
                    self.assertEqual(transport.get.call_args.args, (STAFF_URL,))
                    self.assertFalse(transport.get.call_args.kwargs["allow_redirects"])
                else:
                    with self.assertRaises(HTTPException) as failed:
                        fetch_staff()
                    self.assertEqual(failed.exception.status_code, 502)

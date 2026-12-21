import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4
from fastapi import Depends, FastAPI, Request
from fastapi.testclient import TestClient
from app.config import get_settings
from app.database import get_db
from app.models import Profile
from app.deps import get_principal
from app.services.telemetry_identity import attach_identity
from app import telemetry_middleware
from app.services.telemetry import ClientEvent


def request():
    return Request({'type':'http','headers':[]})


class IdentityTests(unittest.TestCase):
    def setUp(self):
        self.enabled=patch.object(get_settings(),'telemetry_enabled',True)
        self.enabled.start()

    def tearDown(self):
        self.enabled.stop()

    def test_same_work_account_counts_once_across_web_and_mobile(self):
        web=request();mobile=request();other=request()
        attach_identity(web,SimpleNamespace(id=uuid4(),email=' Work@Example.test ',role='employee'),'admin')
        attach_identity(mobile,SimpleNamespace(id=uuid4(),email='work@example.test'),'employee')
        attach_identity(other,SimpleNamespace(id=uuid4(),email='other@example.test'),'employee')
        self.assertEqual(web.state.telemetry_user,mobile.state.telemetry_user)
        self.assertNotEqual(web.state.telemetry_user[0],other.state.telemetry_user[0])
        self.assertEqual(len(web.state.telemetry_user[0]),64)
        self.assertNotIn('example',str(web.state.telemetry_user))

    def test_role_is_separate_from_identity_and_capture_can_be_disabled(self):
        a=request();b=request();disabled=request()
        account=SimpleNamespace(id=uuid4(),email='same@example.test',role='employee')
        attach_identity(a,account,'admin');account.role='it';attach_identity(b,account,'admin')
        self.assertEqual(a.state.telemetry_user[0],b.state.telemetry_user[0])
        self.assertEqual(b.state.telemetry_user[1],'it')
        with patch.object(get_settings(),'telemetry_enabled',False):attach_identity(disabled,account,'admin')
        self.assertFalse(hasattr(disabled.state,'telemetry_user'))

    def test_anonymous_ingestion_cannot_claim_an_account(self):
        raw=dict(id=uuid4(),session_id=uuid4(),event='page_view',user_key='fake',user_role='super_admin')
        safe=ClientEvent.model_validate(raw).model_dump()
        self.assertNotIn('user_key',safe);self.assertNotIn('user_role',safe)

    def test_only_verified_principals_reach_server_instrumentation(self):
        app=FastAPI();app.middleware('http')(telemetry_middleware.instrument_request)
        @app.get('/example')
        def example(principal=Depends(get_principal)):
            return {'ok':True}
        db=MagicMock();account_id=uuid4();db.get.return_value=Profile(id=account_id,email='work@example.test',role='employee')
        app.dependency_overrides[get_db]=lambda:db
        client=TestClient(app)
        with patch.object(telemetry_middleware,'record_api') as record, patch('app.deps.decode_token',return_value={'sub':str(account_id),'type':'admin'}):
            self.assertEqual(client.get('/example',headers={'authorization':'Bearer local-test'}).status_code,200)
            identity=record.call_args.kwargs['user']
            self.assertEqual(len(identity[0]),64);self.assertEqual(identity[1],'employee')
            self.assertEqual(client.get('/example',headers={'x-user-key':'forged'}).status_code,401)
            self.assertIsNone(record.call_args.kwargs['user'])
            db.get.return_value=None
            self.assertEqual(client.get('/example',headers={'authorization':'Bearer local-test'}).status_code,401)
            self.assertIsNone(record.call_args.kwargs['user'])

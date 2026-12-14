"""Integration checks opt into an isolated local Unix socket, never a seeded DB."""
import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, func, select
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session, sessionmaker
from app.config import get_settings
from app.database import get_db
from app.deps import get_current_admin
from app.main import app
from app.services import telemetry
from app.telemetry_models import TelemetryEvent as E


def event():
    return dict(id=str(uuid4()),session_id=str(uuid4()),source='web',event='page_view',page='/scan',feature='general',code='unknown',route='other',device='iOS',browser='Safari',build='test',frames=[])


class TelemetryPrivacyTests(unittest.TestCase):
    def test_redacts_all_unstructured_fields(self):
        raw=event();raw.update(page='/people/private@example.test?token=secret',feature='secret',code='secret',route='/employees/private@example.test/password?token=secret',frames=['https://secret.test/foo?token=secret','/_next/static/chunks/abc.js:3:20'],payload='secret',email='private@example.test')
        safe=telemetry.ClientEvent.model_validate(raw).model_dump(mode='json')
        self.assertEqual(safe['page'],'other')
        self.assertEqual(safe['route'],'/employees/{id}/password')
        self.assertEqual(safe['frames'],['/_next/static/chunks/abc.js:3:20'])
        self.assertNotIn('secret',str(safe));self.assertNotIn('private@example.test',str(safe))

    def test_system_insights_events_keep_page_label_and_redact_details(self):
        raw=event();raw.update(page='/dashboard/instrumentation',event='action_success',feature='navigation',flow_id=str(uuid4()),question='private AI question',answer='private AI answer')
        safe=telemetry.ClientEvent.model_validate(raw).model_dump(mode='json')
        self.assertEqual(safe['page'],'/dashboard/instrumentation')
        self.assertNotIn('private AI',str(safe))

    def test_rate_budget_is_bounded(self):
        limiter=telemetry.IngestLimiter()
        self.assertTrue(all(limiter.allow('one') for _ in range(120)))
        self.assertFalse(limiter.allow('one'))
        for i in range(2100):limiter.allow(str(i))
        self.assertLessEqual(len(limiter.keys),2048)

    def test_telemetry_and_polling_dont_record_themselves(self):
        with patch.object(telemetry,'store_events') as save:
            for route in ['/health','/telemetry/events','/telemetry/report','/telemetry/insights','/telemetry/sessions/example','/attendance/qr/display','/attendance/qr/current']:telemetry.record_api(route,200,10,'GET')
            save.assert_not_called()
            telemetry.record_api('/employees/{employee_id}',500,20,'PATCH')
            telemetry.flush_api_events()
            self.assertEqual(save.call_args.args[0][0]['route'],'/employees/{id}')


SOCKET=os.environ.get('CLOCKIT_TELEMETRY_TEST_SOCKET','')

@unittest.skipUnless(SOCKET.startswith(('/tmp/clockit-telemetry-pg.','/private/tmp/clockit-telemetry-pg.')), 'Isolated telemetry PostgreSQL socket not provided')
class TelemetryPostgresTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine=create_engine(URL.create('postgresql+psycopg2',username='clockit_telemetry',database='postgres',query={'host':SOCKET,'port':'55487'}))
        E.__table__.create(cls.engine,checkfirst=True)

    def setUp(self):
        self.db=Session(self.engine);self.db.execute(delete(E));self.db.commit()
        app.dependency_overrides[get_db]=lambda:self.db
        app.dependency_overrides[get_current_admin]=lambda:SimpleNamespace(role='it',email='it@example.test')
        self.patches=[patch.object(telemetry,'SessionLocal',sessionmaker(self.engine)),patch.object(telemetry,'_pruned_at',None),patch.object(get_settings(),'telemetry_enabled',True)]
        for p in self.patches:p.start()
        self.client=TestClient(app)
        telemetry.limiter=telemetry.IngestLimiter()

    def tearDown(self):
        app.dependency_overrides.clear()
        for p in reversed(self.patches):p.stop()
        self.db.close()

    def post(self,events,**kwargs):return self.client.post('/telemetry/events',json={'events':events},**kwargs)

    def test_ingest_deduplicates_and_rejects_invalid_bodies(self):
        value=event()
        self.assertEqual(self.post([value]).status_code,204)
        self.assertEqual(self.post([value]).status_code,204)
        self.assertEqual(self.db.scalar(select(func.count()).select_from(E)),1)
        self.assertEqual(self.post([value]*21).status_code,400)
        self.assertEqual(self.post([value],headers={'origin':'https://other.example'}).status_code,403)
        self.assertEqual(self.client.post('/telemetry/events',content='secret'*6000).status_code,413)
        value['event']='password=secret';result=self.post([value])
        self.assertEqual(result.status_code,400);self.assertNotIn('secret',result.text)

    def test_it_only_and_private_no_cache(self):
        for role in ['hr','front_desk','employee']:
            app.dependency_overrides[get_current_admin]=lambda role=role:SimpleNamespace(role=role,email='staff@example.test')
            self.assertEqual(self.client.get('/telemetry/report').status_code,403)
            self.assertEqual(self.client.get('/telemetry/sessions/'+str(uuid4())).status_code,403)
        for role in ['it','super_admin']:
            app.dependency_overrides[get_current_admin]=lambda role=role:SimpleNamespace(role=role,email='staff@example.test')
            result=self.client.get('/telemetry/report')
            self.assertEqual(result.status_code,200,result.text)
            self.assertEqual(result.headers['cache-control'],'private, no-store')
        app.dependency_overrides.pop(get_current_admin)
        self.assertIn(self.client.get('/telemetry/report').status_code,[401,403])

    def test_counts_funnels_and_latencies(self):
        sid=uuid4();flow=uuid4();old=datetime.now(timezone.utc)-timedelta(minutes=3)
        events=[]
        for name in ['page_view','action_started','action_stalled','action_success']:
            item=event();item.update(session_id=str(sid),flow_id=str(flow),feature='qr_clock_in',event=name,elapsed_ms=45000 if name=='action_success' else None);events.append(item)
        failure=event();failure.update(session_id=str(sid),event='javascript_error',code='TypeError');events.append(failure)
        self.assertEqual(self.post(events).status_code,204)
        for cancelled in [False,True]:
            base=telemetry.ClientEvent.model_validate(event()).model_dump();base.update(event='action_started',flow_id=uuid4(),feature='clock_out',created_at=old)
            self.db.add(E(**base))
            if cancelled:self.db.add(E(**dict(base,id=uuid4(),event='action_cancelled')))
        self.db.commit()
        telemetry.record_api('/attendance/my/clock-in',500,456,'POST')
        telemetry.flush_api_events()
        result=self.client.get('/telemetry/report').json()
        self.assertEqual(result['overview']['page_views'],1)
        self.assertEqual(result['overview']['affected_sessions'],1)
        qr=next(f for f in result['flows'] if f['feature']=='qr_clock_in')
        self.assertEqual((qr['attempts'],qr['completed'],qr['incomplete'],qr['slow']),(1,1,0,1))
        out=next(f for f in result['flows'] if f['feature']=='clock_out')
        self.assertEqual((out['attempts'],out['incomplete'],out['cancelled']),(2,1,1))
        self.assertEqual(result['overview']['server_errors'],1)
        self.assertEqual(result['api_routes'][0]['server_errors'],1)
        self.assertEqual(result['api_routes'][0]['p95_ms'],456)
        trail=self.client.get('/telemetry/sessions/'+str(sid)).json()
        self.assertEqual(len(trail),5);self.assertNotIn('email',str(trail))
        self.assertEqual([r['event'] for r in trail],['page_view','action_started','action_stalled','action_success','javascript_error'])

    def test_retention_prunes_only_telemetry(self):
        raw=telemetry.ClientEvent.model_validate(event()).model_dump();raw['created_at']=datetime.now(timezone.utc)-timedelta(days=91)
        self.db.add(E(**raw));self.db.commit()
        self.assertTrue(telemetry.store_events([telemetry.ClientEvent.model_validate(event()).model_dump()]))
        self.assertEqual(self.db.scalar(select(func.count()).select_from(E)),1)

    def test_calendar_report_filters_both_midnight_boundaries(self):
        now = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)
        today = now.replace(hour=0)
        yesterday = today - timedelta(days=1)
        for timestamp in [yesterday - timedelta(microseconds=1), yesterday,
                          today - timedelta(microseconds=1), today, now + timedelta(seconds=1)]:
            raw = telemetry.ClientEvent.model_validate(event()).model_dump()
            self.db.add(E(**raw, created_at=timestamp))
        self.db.commit()
        with patch('app.routers.telemetry.datetime', wraps=datetime) as clock:
            clock.now.return_value = now
            yesterday_date, today_date = yesterday.date(), today.date()
            for start, end, expected in [
                (yesterday_date, yesterday_date, [(str(yesterday_date), 2)]),
                (today_date, today_date, [(str(today_date), 1)]),
                (yesterday_date, today_date, [(str(yesterday_date), 2), (str(today_date), 1)]),
            ]:
                result = self.client.get('/telemetry/report', params={'date_from': start, 'date_to': end})
                self.assertEqual(result.status_code, 200, result.text)
                data = result.json()
                self.assertEqual(data['overview']['page_views'], sum(views for _, views in expected))
                self.assertEqual([(row['day'], row['views']) for row in data['trend']], expected)

    def test_distinct_users_deduplicate_visits_days_and_account_roles(self):
        from app.services.telemetry_identity import attach_identity
        from starlette.requests import Request
        def actor(email,role):
            req=Request({'type':'http','headers':[]})
            attach_identity(req,SimpleNamespace(id=uuid4(),email=email,role=role),'admin')
            return req.state.telemetry_user
        staff=actor('staff@example.test','employee');admin=actor('it@example.test','it')
        yesterday=datetime.now(timezone.utc)-timedelta(days=1)
        anonymous=telemetry.ClientEvent.model_validate(event()).model_dump()
        anonymous['created_at']=yesterday-timedelta(days=1)
        self.db.add(E(**anonymous));self.db.commit()
        for user in [staff,staff,staff,admin]:telemetry.record_api('/profiles/me',200,10,'GET',user=user)
        telemetry.flush_api_events()
        older=telemetry.ClientEvent.model_validate(event()).model_dump()
        older.update(source='api',event='api_request',user_key=staff[0],user_role='employee',created_at=yesterday)
        self.db.add(E(**older));self.db.commit()
        self.assertEqual(self.post([dict(event(),user_key='fake',user_role='employee')]).status_code,204)
        response=self.client.get('/telemetry/report');self.assertEqual(response.status_code,200,response.text)
        data=response.json();overview=data['overview']
        self.assertEqual(overview['distinct_users'],2)
        self.assertEqual(overview['staff_users'],1);self.assertEqual(overview['admin_users'],1)
        self.assertIsNotNone(overview['first_user_event'])
        self.assertEqual([r['users'] for r in data['trend']],[None,1,2])
        self.assertNotIn(staff[0],response.text);self.assertNotIn('staff@example.test',response.text)
        self.assertNotIn('user_key',response.text)

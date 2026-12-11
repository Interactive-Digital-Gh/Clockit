import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch

import requests
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.config import get_settings
from app.database import get_db
from app.deps import get_current_admin
from app.main import app
from app.services import insight_ai


def sample():
    return dict(days=7, generated_at=datetime.now(timezone.utc), capture_enabled=True,
                overview=dict(sessions=10, affected_sessions=2, distinct_users=4, staff_users=3, admin_users=1, first_user_event='2026-12-11T09:00:00Z', email='private@example.test', user_key='private-user-code'),
                pages=[],features=[],flows=[],api_routes=[],trend=[],devices=[],
                errors=[dict(page='/scan', count=2, reference='private-reference', frames=['secret'], build='private-build')])


class InsightAiTests(unittest.TestCase):
    def setUp(self):
        self.settings = SimpleNamespace(openai_api_key=SecretStr('secret-test-key'), openai_insights_model='gpt-6.1-terra')

    def test_only_aggregate_allowlisted_fields_are_sent(self):
        response = Mock(status_code=200)
        response.json.return_value = dict(status='completed',output=[dict(type='message',content=[dict(type='output_text',text='Two of ten visits reported an error.')])])
        with patch.object(insight_ai.requests, 'post', return_value=response) as post:
            result = insight_ai.explain(sample(), 'Explain these counts', self.settings)
        payload = post.call_args.kwargs['json']
        for private in ['private@example.test','private-reference','private-build','frames','secret-test-key','private-user-code']:
            self.assertNotIn(private, str(payload))
        self.assertFalse(payload['store'])
        self.assertIn('\"distinct_users\":4',payload['input'])
        self.assertEqual(payload['max_output_tokens'],2000)
        self.assertIn('Two of ten', result['answer'])
        self.assertEqual(post.call_args.args[0],'https://api.openai.com/v1/responses')

    def test_provider_errors_are_safe(self):
        for code in [401,403,429,500]:
            response=Mock(status_code=code,text='secret-test-key private-response')
            with patch.object(insight_ai.requests,'post',return_value=response):
                with self.assertRaises(HTTPException) as raised:
                    insight_ai.explain(sample(),'Explain',self.settings)
            self.assertNotIn('secret',str(raised.exception.detail))
            self.assertGreaterEqual(raised.exception.status_code,500)
        with patch.object(insight_ai.requests,'post',side_effect=requests.Timeout('secret-test-key')):
            with self.assertRaises(HTTPException) as raised:
                insight_ai.explain(sample(),'Explain',self.settings)
            self.assertNotIn('secret',str(raised.exception.detail))

    def test_unfinished_empty_and_invalid_responses_rejected(self):
        for data in [dict(status='incomplete'),dict(status='completed',output=[]),dict(status='completed',output=[{'type':'message','content':[{'type':'output_text'}]}])]:
            response=Mock(status_code=200);response.json.return_value=data
            with patch.object(insight_ai.requests,'post',return_value=response):
                with self.assertRaises(HTTPException):insight_ai.explain(sample(),'Explain',self.settings)

    def test_budget_bounds_per_user_and_total(self):
        budget=insight_ai.InsightBudget()
        with patch.object(insight_ai.time,'monotonic',return_value=100):
            self.assertTrue(budget.allow('one'))
            self.assertFalse(budget.allow('one'))
            for n in range(19): self.assertTrue(budget.allow(str(n)))
            self.assertFalse(budget.allow('another'))
        with patch.object(insight_ai.time,'monotonic',return_value=3701):
            self.assertTrue(budget.allow('one'))


class InsightEndpointTests(unittest.TestCase):
    def setUp(self):
        app.dependency_overrides[get_db] = lambda: None
        self.client=TestClient(app)

    def tearDown(self):
        app.dependency_overrides.clear()

    def identity(self, role):
        app.dependency_overrides[get_current_admin] = lambda: SimpleNamespace(id='local-test',role=role,email='local@example.test')

    def test_access_input_and_missing_key(self):
        with patch.object(insight_ai,'explain') as explain:
            self.assertIn(self.client.post('/telemetry/insights',json={}).status_code,[401,403])
            for role in ['employee','hr','front_desk']:
                self.identity(role)
                self.assertEqual(self.client.post('/telemetry/insights',json={}).status_code,403)
            self.identity('it')
            for body in [dict(days=91),dict(question='a'*1501),dict(report={'secret':'no'})]:
                self.assertEqual(self.client.post('/telemetry/insights',json=body).status_code,422)
            with patch.object(get_settings(),'openai_api_key',SecretStr('')):
                self.assertEqual(self.client.post('/telemetry/insights',json={}).status_code,503)
            explain.assert_not_called()

    def test_report_is_built_server_side_and_rate_limited(self):
        for role in ['it','super_admin']:
            self.identity(role)
            with patch.object(get_settings(),'openai_api_key',SecretStr('secret')), patch('app.routers.telemetry.report',return_value=sample()) as report, patch.object(insight_ai.budget,'allow',return_value=True), patch.object(insight_ai,'explain',return_value=dict(answer='Example',days=7,generated_at='2026-12-11')) as explain:
                r=self.client.post('/telemetry/insights',json={'days':30,'question':'Explain'})
                self.assertEqual(r.status_code,200,r.text)
                self.assertEqual(r.headers['cache-control'],'private, no-store')
                self.assertEqual(report.call_args.kwargs['days'],30)
                self.assertEqual(explain.call_args.args[1],'Explain')
        with patch.object(get_settings(),'openai_api_key',SecretStr('secret')), patch.object(insight_ai.budget,'allow',return_value=False), patch.object(insight_ai,'explain') as explain:
            self.assertEqual(self.client.post('/telemetry/insights',json={}).status_code,429)
            explain.assert_not_called()

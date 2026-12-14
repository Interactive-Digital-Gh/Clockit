"""Bounded, first-party telemetry; ingestion is best effort and retention is 90 days."""
import logging
import re
import time
import uuid
from collections import OrderedDict, deque
from datetime import datetime, timedelta, timezone
from threading import Lock
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from ..database import SessionLocal
from ..telemetry_models import TelemetryEvent

RETENTION_DAYS = 90

PAGES = {'/login','/scan','/my-attendance','/traffic','/dashboard','/dashboard/today','/dashboard/me','/dashboard/employees','/dashboard/agencies','/dashboard/attendance','/dashboard/reports','/dashboard/users','/dashboard/qr-code','/dashboard/notifications','/dashboard/instrumentation','/dashboard/work-planning','/dashboard/work-planning/schedules','/dashboard/traffic','/dashboard/traffic/schedules','/kiosk/qr-code'}
PAGES.update('/mobile/' + name for name in ['Home','History','Profile','Login','SignUp','Scanner','Success','Onboarding','EditProfile','Workplace','Security','HelpSupport','NotificationSettings'])
FEATURES = {'navigation','general','sign_in_google','sign_in_password','clock_in','qr_clock_in','clock_out','attendance','reports','export_csv','export_excel','export_pdf','email_report','employees','agencies','users','qr_management','notifications','work_planning','traffic','issue_report','late_reason','session_refresh','sign_out'}
ERROR_EVENTS = ('javascript_error','unhandled_rejection','resource_error','render_error','api_failed','action_failed')
CODES = {'unknown','TypeError','ReferenceError','SyntaxError','RangeError','ChunkLoadError','Error','ApiError','NetworkError','ServerError'}
ROUTES = re.compile(r'^/(?:attendance|auth|profiles|employees|agencies|reports|notifications|issues|schedules|traffic)(?:/[a-zA-Z0-9_{}-]+)*$')


def safe_route(value: str) -> str:
    path = value.split('?', 1)[0].split('#', 1)[0]
    parts = [p if p in {'attendance','auth','profiles','employees','agencies','reports','notifications','issues','schedules','traffic','me','my','today','history','clock-in','clock-out','google','admin','employee','login','password','refresh','logout','qr','display','current','rotate','settings','overview','attendance-summary','email','weekly','day','week','pattern','delegations','report','options','late-reason','role','push-token'} else '{id}' for p in path.strip('/').split('/')]
    result = '/' + '/'.join(parts)
    return result[:120] if ROUTES.fullmatch(result) and parts[0] != '{id}' else 'other'


class ClientEvent(BaseModel):
    model_config = ConfigDict(extra='ignore')
    id: uuid.UUID
    session_id: uuid.UUID
    flow_id: uuid.UUID | None = None
    source: Literal['web','mobile'] = 'web'
    event: Literal['page_view','page_exit','feature_used','action_started','action_success','action_failed','action_stalled','action_cancelled','navigation','page_loaded','javascript_error','unhandled_rejection','resource_error','render_error','google_started','google_success','google_failed','scan_ready','api_failed']
    page: str = Field(default='other', max_length=100)
    feature: str = Field(default='general', max_length=40)
    code: str = Field(default='unknown', max_length=32)
    route: str = Field(default='other', max_length=150)
    status: int | None = Field(default=None, ge=100, le=599)
    elapsed_ms: int | None = Field(default=None, ge=0, le=3_600_000)
    device: Literal['iOS','Android','desktop','other'] = 'other'
    browser: Literal['Safari','Chrome','Firefox','Edge','native','other'] = 'other'
    build: str = Field(default='unknown', max_length=40, pattern=r'^[a-zA-Z0-9._-]+$')
    frames: list[str] = Field(default_factory=list, max_length=5)

    @field_validator('page')
    @classmethod
    def clean_page(cls, value): return value if value in PAGES else 'other'

    @field_validator('feature')
    @classmethod
    def clean_feature(cls, value): return value if value in FEATURES else 'general'

    @field_validator('code')
    @classmethod
    def clean_code(cls, value): return value if value in CODES else 'unknown'

    @field_validator('route')
    @classmethod
    def clean_route(cls, value): return safe_route(value)

    @field_validator('frames')
    @classmethod
    def clean_frames(cls, values):
        return [v for v in values if len(v) < 200 and re.fullmatch(r'/_next/static/[a-zA-Z0-9_./-]+(?::\d+(?::\d+)?)?', v)]


class EventBatch(BaseModel):
    events: list[ClientEvent] = Field(min_length=1, max_length=20)


class IngestLimiter:
    """Per-process budgets with bounded ephemeral keys; no IPs enter the database."""
    def __init__(self):
        self.keys = OrderedDict()
        self.window = 0
        self.total = 0
        self.lock = Lock()

    def allow(self, key):
        now = int(time.monotonic() // 60)
        with self.lock:
            if self.window != now:
                self.keys.clear()
                self.total = 0
                self.window = now
            self.total += 1
            used = self.keys.pop(key, 0) + 1
            self.keys[key] = used
            if len(self.keys) > 2048: self.keys.popitem(last=False)
            return used <= 120 and self.total <= 3000


limiter = IngestLimiter()
_pruned_at = None


def store_events(values):
    global _pruned_at
    try:
        now = datetime.now(timezone.utc)
        for index, value in enumerate(values):
            value.setdefault('created_at', now + timedelta(microseconds=index))
        should_prune = _pruned_at is None or now - _pruned_at > timedelta(hours=1)
        if not values and not should_prune: return True
        with SessionLocal() as db:
            if values:
                db.execute(insert(TelemetryEvent).values(values).on_conflict_do_nothing(index_elements=['id']))
            if should_prune:
                db.execute(delete(TelemetryEvent).where(TelemetryEvent.created_at < now - timedelta(days=RETENTION_DAYS)))
            db.commit()
            if should_prune: _pruned_at = now
        return True
    except Exception:
        logging.getLogger('clockit.telemetry').warning('Telemetry storage unavailable')
        return False


_api_queue = deque(maxlen=500)
_api_lock = Lock()


def flush_api_events():
    with _api_lock:
        values = list(_api_queue)
        _api_queue.clear()
    return store_events(values)


def record_api(route: str, status: int, elapsed_ms: int, method: str, *, user: tuple[str, str | None] | None = None):
    # Route templates only; ignore polling and instrumentation's own requests.
    if route.startswith(('/telemetry','/health','/openapi','/docs')) or route in ('/attendance/qr/display','/attendance/qr/current') or method == 'OPTIONS':
        return
    value = dict(id=uuid.uuid4(), source='api', event='api_request', session_id=None, flow_id=None, page='other', feature='general', code='ServerError' if status >= 500 else 'unknown', route=safe_route(route), status=status, elapsed_ms=min(max(elapsed_ms,0),3_600_000), device='other', browser='other', build='server', frames=[])
    if user:
        value.update(user_key=user[0], user_role=user[1])
    with _api_lock:
        _api_queue.append(value)
        full = len(_api_queue) >= 100
    if full: flush_api_events()

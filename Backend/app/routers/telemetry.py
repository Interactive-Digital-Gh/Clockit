"""First-party telemetry ingestion and an IT-only aggregate report."""
from datetime import date, datetime, time, timedelta, timezone
import hashlib
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import Date, String, case, cast, distinct, func, select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from ..config import get_settings
from ..database import get_db
from ..deps import require_roles
from ..telemetry_models import TelemetryEvent as E
from ..services.telemetry import EventBatch, ERROR_EVENTS, RETENTION_DAYS, limiter, store_events
from ..services.network import get_client_ip

router = APIRouter(prefix='/telemetry', tags=['telemetry'])
it_only = require_roles('it', 'super_admin')


@router.post('/events', status_code=204)
async def ingest(request: Request):
    if not get_settings().telemetry_enabled:
        return Response(status_code=204)
    origin = request.headers.get('origin')
    settings = get_settings()
    allowed = {settings.app_url.rstrip('/'), *[v for v in settings.cors_origin_list if v != '*']}
    if origin and origin.rstrip('/') not in allowed:
        raise HTTPException(403, 'Origin not allowed')
    key = hashlib.sha256((get_client_ip(request) or 'unknown').encode()).hexdigest()
    if not limiter.allow(key):
        return Response(status_code=429, headers={'Retry-After':'60'})
    raw = bytearray()
    async for chunk in request.stream():
        raw.extend(chunk)
        if len(raw) > 32768:
            raise HTTPException(413, 'Event batch too large')
    try:
        batch = EventBatch.model_validate_json(raw)
    except (ValidationError, ValueError):
        # Never echo supplied body/credentials in validation errors.
        raise HTTPException(400, 'Invalid telemetry event batch')
    if not await run_in_threadpool(store_events, [e.model_dump() for e in batch.events]):
        raise HTTPException(503, 'Telemetry temporarily unavailable')
    return Response(status_code=204, headers={'Cache-Control':'no-store'})


def rows(db, stmt):
    return [dict(r._mapping) for r in db.execute(stmt)]


def report_window(now: datetime, days: int, date_from: date | None, date_to: date | None) -> tuple[datetime, datetime, int]:
    if date_from is None and date_to is None:
        return now - timedelta(days=days), now, days
    if date_from is None or date_to is None:
        raise HTTPException(422, 'Choose both a start date and an end date.')
    oldest = now - timedelta(days=RETENTION_DAYS)
    if not oldest.date() <= date_from <= date_to <= now.date():
        raise HTTPException(422, 'Choose dates in order within the 90-day telemetry retention window (UTC).')
    start = datetime.combine(date_from, time.min, tzinfo=timezone.utc)
    end = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=timezone.utc)
    return max(start, oldest), min(end, now), (date_to - date_from).days + 1


@router.get('/report')
def report(
    response: Response,
    days: int = Query(7, ge=1, le=RETENTION_DAYS),
    date_from: date | None = None,
    date_to: date | None = None,
    db: Session = Depends(get_db),
    _=Depends(it_only),
):
    response.headers["Cache-Control"] = "private, no-store"
    now = datetime.now(timezone.utc)
    return build_report(db, now, *report_window(now, days, date_from, date_to))


def build_report(db: Session, now: datetime, start: datetime, end: datetime, days: int):
    window = (E.created_at >= start) & (E.created_at < end)
    client = E.source != 'api'
    error = E.event.in_(ERROR_EVENTS)
    overview = rows(db, select(
        func.count(distinct(E.session_id)).filter(client).label('sessions'),
        func.count().filter(E.event == 'page_view').label('page_views'),
        func.count().filter(client & error).label('error_events'),
        func.count(distinct(E.session_id)).filter(client & error).label('affected_sessions'),
        func.min(E.created_at).label('first_event'),
        func.count(distinct(E.user_key)).label('distinct_users'),
        func.count(distinct(E.user_key)).filter(E.user_role == 'employee').label('staff_users'),
        func.count(distinct(E.user_key)).filter(E.user_role.in_(['it','hr','super_admin','front_desk'])).label('admin_users'),
        func.min(E.created_at).filter(E.user_key.is_not(None)).label('first_user_event'),
        func.count().filter(E.source == 'api').label('api_requests'),
        func.count().filter((E.source == 'api') & (E.status >= 500)).label('server_errors'),
    ).where(window))[0]
    pages = rows(db, select(E.page,
        func.count().filter(E.event == 'page_view').label('views'),
        func.count(distinct(E.session_id)).label('sessions'),
        func.count().filter(error).label('errors'),
        func.count(distinct(E.session_id)).filter(error).label('affected_sessions'),
        func.avg(E.elapsed_ms).filter(E.event == 'page_exit').label('average_active_ms'),
    ).where(window, client, E.page != 'other').group_by(E.page).order_by(func.count().desc()).limit(30))
    features = rows(db, select(E.feature,
        func.count(distinct(E.session_id)).label('sessions'),
        func.count().filter(E.event == 'feature_used').label('uses'),
        func.count().filter(E.event == 'action_started').label('attempts'),
        func.count().filter(E.event == 'action_success').label('completed'),
        func.count().filter(E.event == 'action_failed').label('failed'),
        func.percentile_cont(0.95).within_group(E.elapsed_ms).filter(E.event == 'action_success').label('p95_ms'),
    ).where(window, client, E.feature != 'general').group_by(E.feature).order_by(func.count(distinct(E.session_id)).desc()).limit(40))
    # One outcome per attempt, even when a slow request later succeeds.
    attempts = select(E.feature, E.flow_id,
        func.min(E.created_at).filter(E.event == 'action_started').label('started'),
        func.count().filter(E.event == 'action_success').label('completed'),
        func.count().filter(E.event == 'action_failed').label('failed'),
        func.count().filter(E.event == 'action_stalled').label('slow'),
        func.count().filter(E.event == 'action_cancelled').label('cancelled'),
    ).where(window, client, E.flow_id.is_not(None)).group_by(E.feature, E.flow_id).subquery()
    flows = rows(db, select(attempts.c.feature, func.count().label('attempts'),
        func.sum(case((attempts.c.completed > 0,1),else_=0)).label('completed'),
        func.sum(case(((attempts.c.completed == 0) & (attempts.c.failed > 0),1),else_=0)).label('failed'),
        func.sum(case(((attempts.c.completed == 0) & (attempts.c.failed == 0) & (attempts.c.cancelled == 0) & (attempts.c.started <= end-timedelta(minutes=2)),1),else_=0)).label('incomplete'),
        func.sum(case((attempts.c.slow > 0,1),else_=0)).label('slow'),
        func.sum(case((attempts.c.cancelled > 0,1),else_=0)).label('cancelled'),
    ).where(attempts.c.started.is_not(None)).group_by(attempts.c.feature).order_by(func.count().desc()))
    errors = rows(db, select(E.page,E.feature,E.event,E.code,E.status,E.device,E.browser,E.build,
        func.count().label('count'),func.count(distinct(E.session_id)).label('sessions'),
        func.max(E.created_at).label('last_seen'),func.max(cast(E.session_id,String)).label('reference'),
    ).where(window, client, error).group_by(E.page,E.feature,E.event,E.code,E.status,E.device,E.browser,E.build).order_by(func.count(distinct(E.session_id)).desc(),func.count().desc()).limit(40))
    api_routes = rows(db, select(E.route,
        func.count().label('requests'),
        func.count().filter(E.status >= 500).label('server_errors'),
        func.count().filter((E.status >= 400) & (E.status < 500)).label('client_errors'),
        func.percentile_cont(0.95).within_group(E.elapsed_ms).label('p95_ms'),
    ).where(window,E.source=='api').group_by(E.route).order_by(func.count().filter(E.status >= 500).desc(),func.count().desc()).limit(30))
    trend = rows(db, select(cast(func.timezone('UTC',E.created_at),Date).label('day'),
        func.count().filter(E.event=='page_view').label('views'),
        func.nullif(func.count(distinct(E.user_key)),0).label('users'),
        func.count().filter(client & error).label('errors'),
        func.count().filter((E.source=='api') & (E.status>=500)).label('server_errors'),
    ).where(window).group_by(cast(func.timezone('UTC',E.created_at),Date)).order_by(cast(func.timezone('UTC',E.created_at),Date)))
    devices = rows(db, select(E.device,E.browser,func.count(distinct(E.session_id)).label('sessions'),func.count(distinct(E.session_id)).filter(error).label('affected_sessions')).where(window,client).group_by(E.device,E.browser).order_by(func.count(distinct(E.session_id)).desc()).limit(20))
    return dict(overview=overview,pages=pages,features=features,flows=flows,errors=errors,api_routes=api_routes,trend=trend,devices=devices,generated_at=now,period_start=start,period_end=end,days=days,retention_days=RETENTION_DAYS,capture_enabled=get_settings().telemetry_enabled)


@router.get('/sessions/{reference}')
def session(reference: UUID, response: Response, db: Session = Depends(get_db), _=Depends(it_only)):
    response.headers["Cache-Control"] = "private, no-store"
    return rows(db, select(E.created_at,E.event,E.page,E.feature,E.code,E.status,E.elapsed_ms,E.device,E.browser,E.build,E.frames).where(E.session_id==reference,E.created_at>=datetime.now(timezone.utc)-timedelta(days=RETENTION_DAYS)).order_by(E.created_at,E.id).limit(200))


class InsightQuestion(BaseModel):
    model_config = ConfigDict(extra='forbid')
    days: int = Field(default=7, ge=1, le=RETENTION_DAYS)
    date_from: date | None = None
    date_to: date | None = None
    question: str = Field(default='', max_length=1500)


@router.post('/insights')
def insights(body: InsightQuestion, response: Response, db: Session = Depends(get_db), admin=Depends(it_only)):
    from ..services.insight_ai import budget, explain
    response.headers['Cache-Control'] = 'private, no-store'
    now = datetime.now(timezone.utc)
    window = report_window(now, body.days, body.date_from, body.date_to)
    settings = get_settings()
    if not settings.openai_api_key.get_secret_value():
        raise HTTPException(503, 'AI insights is not configured. Ask IT to set the backend OpenAI key.')
    if not budget.allow(str(admin.id)):
        raise HTTPException(429, 'AI request limit reached. Wait at least 30 seconds and try later.', headers={'Retry-After':'30'})
    data = build_report(db, now, *window)
    return explain(data, body.question, settings)

"""Record route templates, outcomes, latency and verified account pseudonyms; never bodies."""
import time
from .config import get_settings
from starlette.background import BackgroundTasks
from starlette.concurrency import run_in_threadpool
from .services.telemetry import record_api


async def instrument_request(request, call_next):
    if not get_settings().telemetry_enabled:
        return await call_next(request)
    started = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        route = getattr(request.scope.get('route'), 'path', 'other')
        await run_in_threadpool(record_api, route, 500, int((time.perf_counter()-started)*1000), request.method, user=getattr(request.state, 'telemetry_user', None))
        raise
    route = getattr(request.scope.get('route'), 'path', 'other')
    tasks = BackgroundTasks()
    if response.background:
        tasks.add_task(response.background)
    tasks.add_task(record_api, route, response.status_code, int((time.perf_counter()-started)*1000), request.method, user=getattr(request.state, 'telemetry_user', None))
    response.background = tasks
    return response

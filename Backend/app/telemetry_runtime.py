"""Flush buffered API metrics every five seconds and on orderly shutdown."""
import asyncio
from contextlib import asynccontextmanager
from starlette.concurrency import run_in_threadpool
from .config import get_settings
from .services.telemetry import flush_api_events


def with_telemetry(existing):
    @asynccontextmanager
    async def lifespan(app):
        async with existing(app):
            if not get_settings().telemetry_enabled:
                yield
                return

            async def worker():
                while True:
                    await asyncio.sleep(5)
                    await run_in_threadpool(flush_api_events)

            task = asyncio.create_task(worker())
            try:
                yield
            finally:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
                await run_in_threadpool(flush_api_events)
    return lifespan

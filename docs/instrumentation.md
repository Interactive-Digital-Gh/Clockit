# Clockit system insights

IT and super administrators can open **Management → System insights** at
`/dashboard/instrumentation`. The backend enforces the same roles on the report
and anonymous session-trail endpoints; HR and employee roles cannot read them.

The report covers 7, 30 or 90 days: anonymous sessions and affected-session rate,
page views and active time, feature use, action outcomes, possible stalled flows,
client error groups by browser/device/build, and API response latency and 4xx/5xx
outcomes. It does not infer that a person is stuck simply because they left.
An incomplete flow is a started action with no observed terminal outcome after
two minutes. A slow flow exceeded 30 seconds, even if it subsequently completed.
Superseded navigation is recorded as cancelled. Session trails are capped at
200 events. Browser and mobile sessions are approximate visits, not unique people.

## Capture

- Browser instrumentation starts before hydration, records runtime/rejection and
  resource errors, and tracks actual page changes, active time, authentication,
  API-backed actions and attendance report exports. GET feature reads are
  deduplicated for 30 seconds. Arbitrary click text is not captured.
- Mobile instrumentation records allowlisted screens, API actions and JavaScript
  errors while preserving the native error handler. Mobile UI data requires an
  updated app installation. Native OS crashes are outside this capture.
- Server instrumentation records only route templates, status and response time.
  It covers web and mobile API traffic, excludes telemetry itself, health checks,
  preflight requests and kiosk/scanner QR polling. The server buffers at most 500
  events and flushes every five seconds or after 100 events, plus on shutdown.

Browser batches contain up to 20 events, use a bounded 100-event queue, and retry
once on network/server failure. Event UUIDs deduplicate retries in PostgreSQL.
Client event times in the report are receipt times; the order within a batch is
preserved. Duration fields come from the client. Mobile offline telemetry is
best effort and dropped rather than retained on the device. Telemetry failure
must not prevent sign-in, clock-in, or other product actions.

## Data boundaries and operations

No account IDs, names, email addresses, form text, passwords, auth tokens, QR
query values, coordinates, IP addresses or request/response bodies are stored.
Page names, features, categories and screen names use allowlists. Request route
parameters become `{id}`. Only bundled asset positions can enter stack metadata.
Anonymous session IDs last through tab reloads and rotate after 30 minutes of
inactivity; they are separate from authentication. The ingestion endpoint is
public for pre-login and native errors, size-limited and rate-limited. Client
reports are observational and can be forged, blocked or lost; they are not an
audit log, security record or complete census. Rate-limit keys are ephemeral,
hashed network identifiers and never written to the telemetry table.

Events have a 90-day retention window with cleanup at most hourly while the
capture worker runs. Report queries also enforce the retention window. Only
`telemetry_events` is pruned. Set `TELEMETRY_ENABLED=false` on the API to disable
capture; the report then shows that capture is disabled. No third-party service
or analytics credential is needed.

Deploy through the existing CI/CD after approval. Backend migration
`0020_application_telemetry` adds the event table and indexes; data collection
starts after the new API and browser code are live. Historical logs are not
backfilled. Mobile changes need a separate app release. This migration follows
`0019_hr_work_planning`; inspect any other pending changes before release.

## Verification

- Backend: `TELEMETRY_ENABLED=false .venv/bin/python -m unittest discover -s tests`
- Frontend: `node --test tests/instrumentation.test.mjs`, ESLint, TypeScript and
  a production build. Mobile: `npx tsc --noEmit`.
- PostgreSQL integration tests in `test_telemetry.py` opt in only via
  `CLOCKIT_TELEMETRY_TEST_SOCKET`, pointing to an isolated local
  `/tmp/clockit-telemetry-pg.*` Unix socket (port 55487, role `clockit_telemetry`).
  They never use the configured development or production database. Runtime QA
  data and accounts must stay local and out of commits/deployments.

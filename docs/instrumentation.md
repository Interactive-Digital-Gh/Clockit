# Clockit system insights

IT and super administrators can open **Management → System insights** at
`/dashboard/instrumentation`. The backend enforces the same roles on the report
and anonymous session-trail endpoints; HR and employee roles cannot read them.

Choose Today, Yesterday, a custom date range, or a rolling 7, 30, or 90 days.
Calendar dates use UTC and include both the start and end dates. The oldest
date may contain partial data because retention is measured from the current
time. AI explanations use the same period as the report.

The report covers anonymous sessions and affected-session rate,
distinct authenticated work accounts (including staff/admin breakdown and daily counts), page views and active time, feature use, action outcomes, possible stalled flows,
client error groups by browser/device/build, and API response latency and 4xx/5xx
outcomes. It does not infer that a person is stuck simply because they left.
An incomplete flow is a started action with at least two minutes left in the
period and no observed terminal outcome within that period. A slow flow exceeded
30 seconds, even if it subsequently completed.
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
- Server instrumentation records route templates, status, response time and a server-verified account pseudonym/role after authentication.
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

No raw account IDs, names, email addresses, form text, passwords, auth tokens, QR
query values, coordinates, IP addresses or request/response bodies are stored.
Page names, features, categories and screen names use allowlists. Request route
parameters become `{id}`. Only bundled asset positions can enter stack metadata.
Anonymous session IDs last through tab reloads and rotate after 30 minutes of
inactivity; they are separate from authentication. The ingestion endpoint is
public for pre-login and native errors, size-limited and rate-limited. Client
reports are observational and can be forged, blocked or lost; they are not an
audit log, security record or complete census. Rate-limit keys are ephemeral,
hashed network identifiers and never written to the telemetry table.

Distinct users are derived only from authenticated API activity, never from a
client-provided identifier or anonymous session. The server computes a keyed
HMAC from the normalised work email (falling back to the account type and ID
when email is absent). Web Profiles and mobile Employees with the same work
email count once. The HMAC uses the backend signing secret with a telemetry
purpose prefix; rotating that secret changes the pseudonyms. Changing a work
email can split that account's count. Shared accounts still count as one account,
not several humans. Names, raw emails and pseudonyms are not included in reports,
trails, or AI input; only aggregate counts and first identified activity time are.
Staff means the employee role; administrators includes IT, HR, super_admin and
front_desk. Role changes may cause subtotals to overlap. Period totals deduplicate
across days; daily totals must not be summed. Anonymous kiosk views and failed
sign-ins do not count as identified users. Older events remain unidentified.
Migration `0023_telemetry_distinct_users` adds nullable columns and an index; no
historical backfill is performed. Mobile API usage is counted without requiring
an app release, although mobile screen telemetry still needs the updated app.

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

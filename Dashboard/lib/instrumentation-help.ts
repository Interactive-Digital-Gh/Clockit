/** Keep these explanations aligned with the aggregate queries in routers/telemetry.py. */
export interface InsightColumn { label: string; help: string }
export const INSIGHT_COLUMNS = {
  features: [
    { label: "Feature", help: "The part of Clockit being used, such as signing in, clocking in, exporting a report, or saving a schedule." },
    { label: "Sessions", help: "How many anonymous visits included this feature during the selected period. A person can have more than one visit; this is not a count of employees." },
    { label: "Read uses", help: "How often the app recorded someone viewing this feature's data. Repeat reads on the same page within 30 seconds are counted once. This is not a count of button clicks." },
    { label: "Attempts", help: "How many times an action was started, such as pressing Clock in or submitting a schedule. Retrying starts a new attempt." },
    { label: "Completed", help: "Actions for which the app received a successful result. This counts actions, not people. Viewing data is counted separately under Read uses." },
    { label: "Failed", help: "Actions for which the app received an error, such as a refused sign-in or a failed save. It does not mean every error is a software bug." },
    { label: "p95 completion", help: "The time within which 95% of successful actions finished, measured in the app. For example, 2 s means roughly 95 out of 100 successful actions finished within 2 seconds. This is not the average; — means no timing was recorded." },
  ],
  flows: [
    { label: "Flow", help: "A task someone tried to complete, such as signing in, navigating to another screen, or clocking in." },
    { label: "Started", help: "The number of separate attempts with a recorded start in this period. One person may start the same task several times." },
    { label: "Completed", help: "Attempts with a recorded successful finish. A task that took over 30 seconds can still appear here once it succeeds." },
    { label: "Failed", help: "Attempts with a recorded error and no later successful finish for that same attempt. Cancelled and unfinished tasks are shown separately." },
    { label: "Cancelled", help: "Attempts explicitly cancelled by the app. For example, someone selected another page before the previous navigation finished. These are not counted as unfinished tasks." },
    { label: "No outcome after 2 min", help: "An action started more than 2 minutes ago, but no success, failure, or cancellation was received. The person may have left or lost connectivity, or the action may be stuck. Investigate rather than treating this as a confirmed bug." },
    { label: "Took over 30 sec", help: "Attempts that were still running after 30 seconds. Some may later succeed, so this column can overlap Completed, Failed, or unfinished attempts. Do not add it to the other columns." },
  ],
  pages: [
    { label: "Page", help: "The Clockit screen where activity was recorded. For example, /scan is the QR clock-in page. The address is shown to help IT locate the screen; private URL values are removed." },
    { label: "Views", help: "How many page-opening events were received. Returning to or reloading a page can add another view, even in the same visit." },
    { label: "Sessions", help: "Anonymous visits with any recorded activity on this page. One visit can include multiple page views or errors, so this will not necessarily match Views." },
    { label: "Error events", help: "How many error reports came from this page. A single visit can produce several reports. This is a count of events, not people or unique bugs." },
    { label: "Affected sessions", help: "Anonymous visits with at least one error on this page. A visit is counted once here even if it generated multiple errors." },
    { label: "Average active time", help: "The average recorded time spent with the page visible before leaving it. Hidden-tab time is excluded. Long time alone does not prove someone was stuck; a dash means no exit timing was received." },
  ],
  errors: [
    { label: "Page / feature", help: "Where the problem happened, which feature was involved, and the app build that reported it. The build identifier helps IT compare problems before and after a release." },
    { label: "Error", help: "The kind of failure and its technical category. TypeError is a JavaScript problem; API errors concern a request to the server. A number such as 401 means sign-in was required; 403 means access was refused; 500 means a server failure. Unknown means no more specific category was received." },
    { label: "Device / browser", help: "The device family and browser reporting this error, such as iOS / Safari. Native means the mobile app. Use this to see whether a problem is concentrated on one platform." },
    { label: "Sessions", help: "How many anonymous visits encountered this grouped problem. Several visits can belong to the same person, and one visit may appear in several problem groups." },
    { label: "Events", help: "How many reports belong to this problem group. The group shares the page, feature, error, browser, device and app build. Repeated reports can come from the same visit." },
    { label: "Last seen", help: "The latest time the server received an event in this problem group, displayed in your browser's local time. It can be later than the actual problem if reporting was delayed." },
    { label: "Anonymous reference", help: "Open an example affected visit to inspect the events around the error. This is a sample reference, not necessarily the latest visit, and does not identify an employee." },
  ],
  trail: [
    { label: "Time", help: "When the server received this event, shown in your browser's local time. Events are sent in batches, so nearby times can represent actions that happened earlier." },
    { label: "Page", help: "The screen associated with this event. Other means it did not match a recognised screen. No private query-string values are shown." },
    { label: "Event", help: "What the app reported: a page view, an action starting, an action finishing, or a failure. Read down the rows to follow the visit's recorded sequence." },
    { label: "Feature", help: "The task or part of Clockit associated with this event. General means no more specific feature label was attached." },
    { label: "Outcome", help: "The error category and any server response code attached to this event. Unknown does not mean the action failed; look at Event to see whether it succeeded, failed or simply recorded a page opening." },
    { label: "Duration", help: "Elapsed time attached to this event. For an action, this measures how long it ran; for a page exit, it measures recorded active page time. A dash means no duration was attached." },
  ],
  api: [
    { label: "Route template", help: "The server operation being called. For example, /attendance/my/clock-in records a clock-in. Parameters are replaced with placeholders such as {id}; these are not employee details." },
    { label: "Requests", help: "How many calls the server observed for this operation, including web and mobile calls. Calls are buffered briefly before appearing. Health checks, telemetry requests and QR polling are excluded." },
    { label: "4xx", help: "Requests the server refused or could not accept, such as 401 for a missing sign-in, 403 for insufficient permission, or 422 for invalid input. These may reflect normal rules rather than server bugs." },
    { label: "5xx", help: "Requests that failed on the server. Repeated 5xx responses usually need IT investigation. This is a count of requests, not a count of affected people." },
    { label: "p95 response", help: "The server response time within which 95% of these requests finished. For example, 500 ms means roughly 95 out of 100 finished within half a second. This excludes the phone's network and page rendering; — means no timing was received." },
  ],
  devices: [
    { label: "Device", help: "The device family reported by the app: iOS, Android, desktop or other. Other means the device could not be classified." },
    { label: "Browser", help: "The browser family, such as Safari or Chrome. Native means the installed mobile app; other means the browser was not recognised." },
    { label: "Sessions", help: "Anonymous visits on this device/browser combination. The same person using two devices can contribute more than one visit." },
    { label: "Sessions with errors", help: "Visits on this device/browser combination with at least one error. Compare this with Sessions: 5 out of 10 is a larger affected share than 5 out of 100. Small samples may not represent everyone." },
  ],
} satisfies Record<string, InsightColumn[]>

export const METRIC_HELP: Record<string, string> = {
  "Distinct signed-in users": "Different authenticated work accounts with observed API activity in the selected period. Repeat visits, browsers, and web/mobile use of the same work email count once. Staff means the employee role; administrators includes IT, HR, super administrators and front desk. Role changes can make those subtotals overlap. This measures accounts, not verified individual humans. Anonymous visitors and kiosk views are excluded. Older anonymous visits cannot be identified; a dash means no identified activity has been received.",
  "Observed sessions": "Anonymous visits with recorded website or mobile activity in the selected period. A session usually continues through page changes and reloads and resets after 30 minutes of inactivity. One person can have many sessions, so this is not a count of employees.",
  "Sessions with errors": "Visits with at least one recorded error divided by all observed visits, multiplied by 100. For example, 10% means 1 in 10 observed visits encountered an error. Repeated errors in the same visit do not increase this percentage.",
  "Possibly incomplete actions": "Actions that started more than 2 minutes ago without a recorded success, failure or cancellation. Someone may have left the page or lost connection, so this suggests where to investigate; it does not prove the system got stuck.",
  "Server errors": "All observed API requests in this period that returned a 5xx server error. One visit can create multiple failed requests. This is different from browser errors and does not count unique people.",
}

export const SECTION_HELP = {
  daily: "See when usage or problems increased. Blue counts page views, red counts client error events, orange counts server failures, and green counts distinct signed-in users per day. Daily user counts cannot be added together to get the period total. Gaps in the green line mean no identified activity was received. The lines use different kinds of counts, not percentages. Dates are grouped in UTC (the same clock as Ghana).",
  features: "See which features were used across the most visits, and whether recorded actions succeeded. Sessions, views and attempts measure different things; use the question marks to compare them correctly.",
  flows: "Look for tasks with failures, missing outcomes or long waits. These are investigation leads. A slow action can still complete, and someone leaving the app is not necessarily stuck.",
  pages: "See where people spent time and which screens reported errors. Compare affected visits with total visits before deciding a busy page is unusually problematic.",
  errors: "Find repeated problems, grouped by screen, feature, error, device, browser and app version. Groups affecting the most visits appear first. Click a reference for an example visit's event trail.",
  trail: "Follow up to 200 recorded events from one anonymous visit. These are event reports, not a screen recording. They can be incomplete and do not identify the employee.",
  api: "Check whether server operations were rejected, failed or slow. These measurements cover server calls from web and mobile, not the full time someone waited on their device. The table shows up to 30 routes, prioritising server errors.",
  devices: "Check whether problems are concentrated on a browser or device family. Compare affected visits to the total for that combination; a larger raw error count can simply mean more people used it.",
}

# KlishtAlasa Activity Monitor: browser extension

Manifest V3 extension for **Chrome/Chromium** and **Firefox**. It records which **domain** is in the
browser foreground and for how long, and sends completed intervals to the local KlishtAlasa backend.

```
Browser extension -> local HTTP API -> FastAPI backend -> SQLite -> Activity Monitor frontend
```

The backend is the source of truth. The extension never touches the database and never talks to the
frontend, keeps no statistics, and does not classify anything (see [Classification](#classification)).

> **Foreground time is not attention.** A tab can be in the foreground while nobody is looking, reading or
> learning. There is deliberately **no idle detection**. Treat these numbers as "time this domain was in the
> focused browser window", nothing more.

## What is collected (and what never is)

Sent per event, exactly these five fields (the API contract):

| field | example |
|---|---|
| `event_id` | random UUID, generated once per interval (idempotency key) |
| `browser` | `chrome` or `firefox` (build target) |
| `domain` | `www.khanacademy.org` |
| `started_at`, `ended_at` | `2026-12-16T09:00:00.000Z` (UTC) |

Never collected or sent: full URL, path, query, fragment, port, credentials, page title, page content, form
input, keystrokes, clipboard, screenshots, browsing history. The extension reads a tab's URL only to
reduce it to a hostname in memory; the URL is discarded immediately. Tests assert this for payloads **and**
for everything stored in `storage.local`.

Private/incognito windows are not tracked (`"incognito": "not_allowed"`).

## Layout

```
apps/extension/
  src/
    core/            pure logic, no browser APIs (unit-tested)
      domain.ts        URL -> hostname normalization
      validate.ts      client-side check of the event contract
      tracker.ts       foreground tracking -> completed intervals
      queue.ts         persistent event queue (one storage key per event)
      delivery.ts      batching, confirmation, retry/backoff, quarantine
      config.ts        settings validation (loopback-only backend URL)
      log.ts           logger that cannot print the token
    browser/         thin adapters over the WebExtension API
    app.ts           wiring: browser events -> tracker, poll/alarm -> delivery
    background.ts    entry point (service worker / event page)
    options/         options page (backend URL, token, delivery status)
  scripts/build.mjs  builds dist/chrome and dist/firefox (different manifests)
  test/unit          fake-browser tests
  test/integration   tests against the REAL backend
  e2e/               real Chrome/Firefox scripts (not part of `npm test`)
```

## How foreground tracking works

* Browser events (tab activated/updated/removed/replaced/attached/detached, window focus/removed) only
  **trigger a reconcile**. The tracker then asks the browser for the ground truth: the active tab of the
  currently **focused** window (`windows.getAll()` + `tabs.query()`). It does not trust event order.
* Reconciles run strictly one after another, so there is exactly one open session and sessions can never
  overlap. Closing the old session and opening the next one is a single atomic storage write.
* A session ends when the domain changes, the tab is closed, the window loses focus or closes, or an
  internal page (`chrome://`, `about:`, `moz-extension://`, ...), IP address or single-label host
  (`localhost`) comes to the front. Sessions under 1 s are dropped. Same-domain navigation does not split
  a session.
* A session longer than 1 h is split (the API rejects events over 24 h).
* **Safety net for missed events.** Chromium on Linux does not always fire `windows.onFocusChanged` when
  another application takes focus, although `windows.getAll()` reports the window as unfocused (found
  during real-browser testing). The tracker therefore also re-checks every **3 s**, and once 400 ms after
  focus events. Worst-case error for a missed transition is one poll interval (3 s). The poll doubles as the
  heartbeat described next. Cost: one cheap API call per 3 s, which also keeps an MV3 service worker alive.
* **Minimized windows.** A minimized window is not foreground. Firefox 162 (verified in a real browser) keeps
  reporting `focused: true` for the focused window after it is minimized, with `state: "minimized"` and **no
  event**, so the tracker checks `state` and the 3 s poll catches it. Chromium reports `focused: false`.
* **Restart/crash/sleep.** The open session is persisted with a heartbeat. After a browser restart
  (detected through `storage.session`, which is wiped on restart) or when the heartbeat is older than 3
  minutes (computer sleep), the session is closed **at its last heartbeat**, so downtime is never counted.
  A crash loses at most the last poll interval. The event id is fixed when a session opens, so closing the
  same session twice cannot create two events.
* Timestamps are UTC ISO-8601. The clock never moves backwards inside the tracker; events with
  `end <= start` are discarded. The backend computes the duration from the timestamps.

## Classification

**The extension does not classify.** This differs from the original task text and is deliberate: the API
contract (`docs/API.md`) gives `ActivityEventIn` exactly the five fields above with `extra="forbid"`
(a `category` field is answered with `422`), and the backend already classifies server-side with
deterministic domain rules (suffix match on a dot boundary, so `notkhanacademy.org` and
`khanacademy.org.evil.example` do **not** match `khanacademy.org`). A second rule set in the extension would
be a duplicate that cannot be sent anywhere and could only drift. The backend's `classification_source`
(`rule` / `unknown` / `override`; legacy `user`) is authoritative, and a manual correction is a persistent classification of the whole
domain (backend domain overrides, see `docs/API.md`). It is never overwritten when the same (old) event is re-sent, because a re-sent `event_id` is reported as a
duplicate and left untouched. Integration tests prove this against the real backend.

## Delivery, buffering and retry

* Each finished interval is written to `storage.local` under `evt:<event_id>` (survives service-worker
  stops, browser restarts and crashes).
* A flush runs every minute (`alarms`), on demand ("Send now") and when settings are saved. It sends up to
  **100 events** per request, oldest first.
* An event is removed **only after the server confirms it**: HTTP 200 with `received == sent` and
  `accepted + duplicates == sent`. Duplicates count as confirmed. The same `event_id` and payload are used
  on every attempt.
* Failures use exponential backoff with +-20 % jitter: 1 min, 2, 4 ... capped at 30 min. The next attempt time
  is persisted. Nothing is retried in a tight loop.
  `401/403` keeps all data and waits at least 15 min (saving new settings retries immediately);
  `413` halves the batch; `409/422` isolates the offending event, which is moved to `dead:<id>` (kept, never
  retried, never silently deleted); five rejections in one flush stop the flush as a likely contract problem;
  `429`, `5xx` (including `503` "ingestion not configured") and network errors are retried.
* There is **no queue cap that drops events**. See [Data retention and storage limits](#data-retention-and-storage-limits).

## Data retention and storage limits

Rule: **a valid event leaves the local queue only after the server confirmed it** (HTTP 200, `accepted +
duplicates == sent`). Nothing else deletes it: no count cap, no age limit, no dead-letter expiry. `event_id`
and payload never change across retries. Every place that can remove or overwrite stored data was audited:

| code path | what it removes | when |
|---|---|---|
| `delivery.ts` after a batch | the events of that batch | only after the server confirmed them |
| `delivery.ts` `quarantine` | the `evt:` copy of one event | only after it was copied to `dead:` (never zero copies) |
| `queue.ts` unreadable entries | the `evt:` key of an entry that fails validation | only after it was copied to `corrupt:` |
| `tracker.ts` backlog | the in-memory backlog | only after the atomic storage write succeeded |

* **Quarantine (`dead:`)**: events the server permanently rejected (`409`, `422`, or `413` for a single event).
  Kept forever, never retried as pending events, never deleted by the extension. `corrupt:` entries (local entries
  that fail validation) are treated the same way. The options page and the toolbar badge report their count.
* **Storage is finite.** Measured in real browsers: Chromium 159 reports `QUOTA_BYTES = 10 485 760` (10 MB) and really
  rejects larger writes (`Resource::kQuotaBytes quota exceeded`); one stored event is about 220 bytes, so roughly 45 000
  events fit. Firefox 162 reports no quota (a 12 MB write succeeded; it is bounded by the profile's disk quota) and about
  310 bytes per event. The extension does **not** request `unlimitedStorage`.
* **Warnings, not deletion.** From 10 000 waiting events, or 80 % of the quota (where the browser reports it), the
  options page shows a warning; from 95 % an error. Delivering the queue to the backend frees space.
* **Write failures are explicit.** If a storage write fails (quota exceeded, I/O error) the finished sessions stay in
  memory with their `event_id`, the write is retried on every 3 s poll, the toolbar shows a red **!** badge, the
  options page lists the problem, and the failure is logged. If 1 000 sessions pile up in memory the tracker
  **pauses** (opens no new session) instead of discarding anything, and resumes when storage works again.
  Failed reads of the queue or settings are reported the same way, never treated as an empty queue.
* **Remaining limitation:** events that exist only in memory (storage failing) are lost if the browser or background
  page stops before storage recovers. That is the one case where data can be lost, and it is reported while it
  happens. While tracking is paused nothing new is recorded (a gap, not a deletion).

## Authentication

Uses the backend's existing extension authentication (`services/api/app/core/extension_auth.py`); nothing new
was added.

* `Authorization: Bearer <token>` on every request. The token is entered on the options page, stored only in
  `storage.local` (never `storage.sync`), never put in a URL or body, never logged (the logger redacts the
  token and any `Bearer` value; a test forces a failure whose error text contains the token).
* Requests use `credentials: omit`, `redirect: error` (the token is never forwarded to a redirect target) and
  `referrerPolicy: no-referrer`.
* The backend also checks `Origin` and `Host`. The extension only accepts a loopback backend URL
  (`127.0.0.1` or `localhost`), and the manifest host permissions cover only those.
* CORS is not authentication and is not relied on: extension requests go through host permissions and are
  authenticated by token + Origin allowlist.

## Configure the backend

In `services/api/.env`:

```bash
KLISHTALASA_EXTENSION_TOKEN=<generated token, at least 32 characters>
# the extension's own origin(s) (the options page shows yours):
KLISHTALASA_EXTENSION_ALLOWED_ORIGINS=["chrome-extension://kgjnenfjlkaacpcdhfchlhmimmllknin","moz-extension://<your-firefox-uuid>"]
```

* **Chrome:** the id is stable because the build includes a development public key. `kgjnenfjlkaacpcdhfchlhmimmllknin`.
  (Store builds must use their own key.)
* **Firefox:** the `moz-extension://` UUID is random **per profile** and is never hardcoded anywhere. Install first,
  then copy the origin shown on the extension's options page ("Backend allow-list value") into the backend
  setting. Verified in real Firefox 162: that value equals the UUID Firefox assigned (read from the browser's
  `extensions.webextensions.uuids` preference), a backend that allows exactly that origin accepts the extension while
  one with an empty allow-list answers `403`, and the UUID stays the same after a restart with the same profile. A
  new profile gets a new UUID, so update the backend setting then. The `id` in the Firefox manifest
  (`activity-monitor@klishtalasa.local`) is the add-on id, **not** the UUID.
* Without a token the backend answers `503` and the extension keeps its events and retries.

Then open the extension's options page, enter the API URL (default `http://127.0.0.1:8000/api/v1`) and the
token, press **Save**. The Status table shows pending events, the last result (`ok`, `auth (HTTP 403)`,
`network`, ...) and the next retry time, so a broken connection is visible.

## Build and test

```bash
cd apps/extension
npm install
npm run typecheck      # tsc --noEmit (strict)
npm run build          # dist/chrome and dist/firefox
npm test               # unit + integration
npm run test:unit      # fake browser only, no backend needed
npm run test:integration
```

`test:integration` starts the **real** backend (uvicorn, temporary SQLite, Alembic migrations) from
`services/api/.venv`. Override with `KLISHTALASA_API_DIR` / `KLISHTALASA_API_PYTHON`. If that Python
environment is missing the suite is **skipped with a visible warning**, not passed silently.

### Real-browser end-to-end (optional)

Four scripts in `e2e/` drive an actual browser under a virtual display and check what the extension and the real
backend recorded. They need `Xvfb`, `xdotool`, a window manager (`openbox`), `xeyes`, `xterm`, Python with
`selenium`, plus a browser and its driver. They are not part of `npm test`.

| script | what it checks |
|---|---|
| `browser_e2e.py` | install, options page, shown origin == real origin, tab/window/app focus changes, `403` vs `200` by Origin, delivery, privacy of stored rows. `--expect-blur-honored` makes OS-level blur a hard requirement (Chromium). |
| `browser_restart_e2e.py` | `SIGKILL` crash and restart with the same profile: interrupted session kept, delivered once, downtime not counted. Firefox: UUID unchanged. |
| `storage_failure_e2e.py` | Chromium only (real 10 MB quota): fills storage, runs sessions, checks the failure is explicit (health error, toolbar badge), nothing is lost, everything is persisted once after space is freed. Firefox: only the badge/health API is checked, quota exhaustion is `NOT VERIFIED`. |
| `focus_diagnostic.py` | what the **extension API** reports (`windows.getAll()` flags, never `document.hasFocus()`), and whether the tracker stops. Every stage ends as `PASS`, `FAIL` or `NOT VERIFIED`; `NOT VERIFIED` is not a pass. |

```bash
npm run build
xvfb-run -s "-screen 0 1280x1024x24" bash -c '
  openbox & sleep 1
  python e2e/browser_e2e.py       --browser chrome  --binary /path/to/chrome  --driver /path/to/chromedriver --expect-blur-honored
  python e2e/focus_diagnostic.py  --browser firefox --binary /path/to/firefox --driver /path/to/geckodriver'
# Firefox only: export MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 (lets the scripts read the UUID and open the options page)
```

`focus_diagnostic.py` uses a second (reader) window with the extension's options page to read the same
`windows.getAll()` data the tracker uses, hands focus between windows through `windows.update`, minimizes and
closes windows, and finally lets another application (xterm) take focus. The X server (`xdotool getactivewindow`) is the
independent oracle that the other application really holds focus. If the oracle says focus moved but the browser
API still reports a focused window, the OS-blur stage is `NOT VERIFIED`: the tracker follows that API, so it cannot be
shown to stop. Page hosts are mapped to 127.0.0.1 without root (Chrome `--host-resolver-rules`, Firefox
`network.dns.localDomains`). Use `xdotool windowfocus` (not only `windowactivate`) if you change the focus helper.

## Install locally

Chromium-based browsers and Firefox differ; do not mix the steps.

### Chrome / Chromium (`dist/chrome`)

1. `npm install && npm run build`
2. Open `chrome://extensions`, enable **Developer mode**.
3. **Load unpacked** and select `apps/extension/dist/chrome`. The extension id is always
   `kgjnenfjlkaacpcdhfchlhmimmllknin` (stable development key), so the backend origin is
   `chrome-extension://kgjnenfjlkaacpcdhfchlhmimmllknin`.
4. Open the extension's **Details -> Extension options**, enter URL and token, **Save**.
5. The extension survives browser restarts; no reinstall needed.

### Firefox (`dist/firefox`)

1. `npm install && npm run build`
2. Open `about:debugging#/runtime/this-firefox`.
3. **Load Temporary Add-on...** and select `apps/extension/dist/firefox/manifest.json`.
4. Open the add-on's options (`about:addons` -> KlishtAlasa Activity Monitor -> Preferences). Copy the
   **origin shown there** (`moz-extension://<uuid>`, different on every profile) into
   `KLISHTALASA_EXTENSION_ALLOWED_ORIGINS` and restart the backend.
5. Enter URL and token, **Save**.
6. **After every Firefox restart repeat step 3.** Firefox removes temporary add-ons on exit. Settings, queued events and the
   UUID are kept for the same profile (verified), but the add-on must be loaded again. A permanent install needs a signed
   build (Developer Edition/Nightly/ESR can use `xpinstall.signatures.required=false`).
7. Host access to `127.0.0.1`/`localhost` worked immediately for the temporary add-on (verified). The behaviour of
   Firefox's permission prompts for a permanent install was not tested.

## Verification status

Results of the last run (Chromium 159.0.8154.112, ungoogled build; Firefox 162.0; both under Xvfb + openbox):

| check | Chromium | Firefox |
|---|---|---|
| `browser_e2e.py` (install, options, origin, 403/200, tracking, privacy) | 18/18 | 17/17 |
| `browser_restart_e2e.py` (crash + restart) | 6/6 | 7/7 |
| `focus_diagnostic.py` A-E (API flags follow focus, tracker stops/resumes, minimize, window close) | 5/5 PASS | 5/5 PASS |
| `storage_failure_e2e.py` (quota exceeded: explicit error + badge, nothing lost, recovery) | 7/7 PASS | 2 PASS, quota path **NOT VERIFIED** |
| `focus_diagnostic.py` F: **OS-level blur** (another application takes focus) | **PASS** | **NOT VERIFIED** |

* **Firefox OS-level blur is not verified.** In this Xvfb environment the X server confirms that another
  application holds focus, but Firefox's own `windows.getAll()` keeps reporting `focused: true`, `document.hasFocus()` stays
  `true` and `windows.onFocusChanged` never fires. This was tried with openbox, without a window manager, with
  `GDK_CORE_DEVICE_EVENTS=1`, and with WM-mediated and direct X focus changes. Whether this is a Xvfb artefact
  or a Firefox limitation is not determined. Consequence in this environment: a blurred period is counted as foreground
  (measured: 16 s recorded vs 16.4 s expected if blur is ignored, 11.4 s if honoured). **Test on a real desktop
  session before relying on Firefox blur handling.**
* What **is** verified in real Firefox: the API reports focus hand-over between Firefox windows (with the `-1` then `id`
  event pattern), the tracker follows it, a focused window that is minimized stops tracking (Firefox keeps
  `focused: true`, so this needed the `state` check), closing the focused window, crash recovery, delivery, Origin
  handling and the UUID.
* Unit (fake browser) and integration (real backend) tests: `npm test`. Unit tests cover the Firefox event patterns but
  cannot show real OS behaviour.

## Limitations

* Foreground time does not prove attention (see top). Audio/video playing in a background tab, or a page
  read while another window is focused, is not counted.
* Accuracy: a missed focus event or a crash costs at most one poll interval (3 s); sub-second sessions are
  dropped. Sleep/hibernate is not counted.
* Storage: see [Data retention and storage limits](#data-retention-and-storage-limits). Events held only in memory
  while storage keeps failing are lost if the background page stops first.
* `tabs` permission is required to read the active tab's URL. Chrome words it as "read your browsing history";
  the extension uses it only to extract the hostname.
* Not tracked: private windows, internal pages, IP addresses, single-label hosts (`localhost`, intranet
  names), minimized windows. `www.` is **not** stripped (the backend does not strip it either), so `www.example.com` and
  `example.com` are separate domains.
* Chrome MV3 service workers can be stopped by the browser; state is persisted and the 3 s poll plus the
  1-minute alarm revive tracking. Chrome versions before 120 and Firefox before 128 are unsupported.
* Not verified: Google Chrome (branded), Edge, Brave, Safari, Windows, macOS, Firefox OS-level blur on a real desktop,
  Firefox permanent install and its permission prompts, multi-monitor setups.
* The development key in the Chrome manifest is public and only gives a stable local id.

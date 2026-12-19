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
(`rule` / `user` / `unknown`) is authoritative, and a manual correction applies to one stored event and is
never overwritten when the same (old) event is re-sent, because a re-sent `event_id` is reported as a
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
* The queue is capped at 10 000 events (oldest dropped and counted). Corrupt entries are removed, never sent.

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
* **Firefox:** the `moz-extension://` UUID is random **per profile**. Install first, then copy the origin shown on the
  extension's options page ("Backend allow-list value") into the backend setting.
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

`e2e/browser_e2e.py` and `e2e/browser_restart_e2e.py` drive an actual browser under a virtual display, install
the built extension, configure it through its own options page, switch tabs/windows/applications, then check
what the real backend stored. Needs: `Xvfb`, `xdotool`, a window manager (`openbox`), `xeyes`, Python with
`selenium`, plus a browser and its driver:

```bash
npm run build
xvfb-run -s "-screen 0 1280x1024x24" bash -c '
  openbox & sleep 1
  python e2e/browser_e2e.py          --browser chrome  --binary /path/to/chrome  --driver /path/to/chromedriver
  python e2e/browser_restart_e2e.py  --browser firefox --binary /path/to/firefox --driver /path/to/geckodriver'
# Firefox only: export MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 (lets the script open the options page)
```

Page hosts are mapped to 127.0.0.1 without root (Chrome `--host-resolver-rules`, Firefox
`network.dns.localDomains`). Use `xdotool windowfocus` (not `windowactivate`) if you change the focus helper.

## Install locally

### Chrome / Chromium

1. `npm install && npm run build`
2. Open `chrome://extensions`, enable **Developer mode**.
3. **Load unpacked** and select `apps/extension/dist/chrome`.
4. Open the extension's **Details -> Extension options**, enter URL and token, **Save**.

### Firefox

1. `npm install && npm run build`
2. Open `about:debugging#/runtime/this-firefox`.
3. **Load Temporary Add-on...** and select `apps/extension/dist/firefox/manifest.json`.
4. Open the add-on's options (about:addons -> KlishtAlasa Activity Monitor -> Preferences), copy the shown
   origin into the backend allowlist, enter URL and token, **Save**.

Firefox removes temporary add-ons when it closes, so repeat step 3 after each restart (stored settings and
queued events are kept for the same add-on id). A permanent install needs a signed build (Developer
Edition/Nightly/ESR can use `xpinstall.signatures.required=false`).

## Verification status

See the report that accompanies the change for exact results. In short:

* Unit (fake browser) and integration (real backend) tests: `npm test`.
* **Chromium 159** (ungoogled-chromium portable build) and **Firefox 162** were driven for real under Xvfb.
  Both: extension loads, options page works, `Origin` is the extension origin (backend with an empty
  allowlist answered `403`, with the origin allowed `200`), tab switches/navigation/tab close tracked, internal and
  IP pages ignored, nothing in the backend's stored rows resembles a URL or title, crash + restart keeps the
  interrupted session and delivers it once.
* OS-level **blur** was verified in Chromium only. In this Xvfb environment Firefox itself never reports
  focus loss (`document.hasFocus()` stays `true`, `windows.onFocusChanged` never fires, even when another
  client holds X focus), so blur handling in Firefox is covered by unit tests only.

## Limitations

* Foreground time does not prove attention (see top). Audio/video playing in a background tab, or a page
  read while another window is focused, is not counted.
* Accuracy: a missed focus event or a crash costs at most one poll interval (3 s); sub-second sessions are
  dropped. Sleep/hibernate is not counted.
* `tabs` permission is required to read the active tab's URL. Chrome words it as "read your browsing history";
  the extension uses it only to extract the hostname.
* Not tracked: private windows, internal pages, IP addresses, single-label hosts (`localhost`, intranet
  names). `www.` is **not** stripped (the backend does not strip it either), so `www.example.com` and
  `example.com` are separate domains.
* Chrome MV3 service workers can be stopped by the browser; state is persisted and the 3 s poll plus the
  1-minute alarm revive tracking. Chrome versions before 120 and Firefox before 128 are unsupported.
* Not verified: Google Chrome (branded), Edge, Brave, Safari, Windows, macOS, Firefox permanent install,
  Firefox host-permission prompts on non-temporary installs, multi-monitor setups.
* The development key in the Chrome manifest is public and only gives a stable local id.

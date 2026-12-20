#!/usr/bin/env python3
"""
Real-browser end-to-end check of the Activity Monitor extension.

Drives an actual Chrome/Chromium or Firefox (under Xvfb so window focus is real),
installs the built extension, configures it through its own options page, moves
between tabs/windows/applications, then verifies what the REAL backend stored.

Not part of `npm test` (needs a browser, Xvfb, xdotool, selenium); see README.

  python e2e/browser_e2e.py --browser firefox --binary /path/firefox --driver /path/geckodriver
  python e2e/browser_e2e.py --browser chrome  --binary /path/chrome  --driver /path/chromedriver
"""
import argparse, json, os, subprocess, sys, tempfile, threading, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from selenium import webdriver
from selenium.webdriver.common.by import By

ROOT = Path(__file__).resolve().parents[1]
API_DIR = Path(os.environ.get("KLISHTALASA_API_DIR", ROOT.parents[1] / "services/api"))
PYTHON = os.environ.get("KLISHTALASA_API_PYTHON", str(API_DIR / ".venv/bin/python"))
TOKEN = "e2e-token-0123456789-abcdefghijklmnopqrstuvwxyz-ABCD"
CHROME_ID = "kgjnenfjlkaacpcdhfchlhmimmllknin"
FIREFOX_GECKO_ID = "activity-monitor@klishtalasa.local"
HOSTS = ["alpha.example.test", "beta.example.test", "khanacademy.org"]
t0 = time.time()
timeline = []  # (seconds, label)


def log(msg):
    print(f"[{time.time()-t0:6.1f}s] {msg}", flush=True)


states = []  # (timestamp, domain-in-foreground-or-None) as the script drives the browser


states_alt = []  # same timeline but as if the browser did NOT report the OS-level blur


def mark(label, state="__keep__", alt="__same__"):
    timeline.append((time.time(), label))
    if state != "__keep__":
        now = time.time()
        states.append((now, state))
        states_alt.append((now, state if alt == "__same__" else alt))
    log(f"-> {label}")


# ---------------- local web server (pages with sensitive-looking titles) ----------------
class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        host = self.headers.get("Host", "?").split(":")[0]
        body = f"<html><head><title>SECRET TITLE {host}</title></head><body><h1>SECRET CONTENT {host}</h1><input type=password></body></html>".encode()
        self.send_response(200); self.send_header("Content-Type", "text/html"); self.send_header("Content-Length", str(len(body))); self.end_headers()
        self.wfile.write(body)
    def log_message(self, *a): pass


def start_pages():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Page)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


# ---------------- real backend ----------------
def start_backend(tmp, origins):
    env = dict(os.environ, KLISHTALASA_DATABASE_URL=f"sqlite:///{tmp}/e2e-{len(origins)}-{time.time_ns()}.db",
               KLISHTALASA_EXTENSION_TOKEN=TOKEN, KLISHTALASA_EXTENSION_ALLOWED_ORIGINS=json.dumps(origins),
               KLISHTALASA_ENVIRONMENT="test")
    subprocess.run([PYTHON, "-m", "alembic", "upgrade", "head"], cwd=API_DIR, env=env, check=True, capture_output=True)
    import socket
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    p = subprocess.Popen([PYTHON, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)],
                         cwd=API_DIR, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    for _ in range(100):
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{port}/api/v1/health", timeout=1); break
        except Exception: time.sleep(0.2)
    else: raise RuntimeError("backend did not start")
    return p, port


def activities(port):
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/v1/activities?limit=100", timeout=5) as r:
        return json.load(r)["data"]


# ---------------- X helpers ----------------
def x(*args):
    return subprocess.run(["xdotool", *args], capture_output=True, text=True).stdout.strip()


def browser_window(cls):
    ids = x("search", "--onlyvisible", "--class", cls).split()
    return ids[-1] if ids else None


def discover_firefox_uuid(driver):
    """The moz-extension:// UUID is random per profile. Read the one Firefox actually assigned."""
    driver.set_context("chrome")
    try:
        raw = driver.execute_script("return Services.prefs.getStringPref('extensions.webextensions.uuids')")
    finally:
        driver.set_context("content")
    return json.loads(raw)[FIREFOX_GECKO_ID]


def open_ext_page(driver, url, firefox):
    """Open an extension page in a new tab and switch to it.
    WebDriver refuses to navigate to moz-extension:// URLs, so Firefox uses a chrome-privileged tab open."""
    before = set(driver.window_handles)
    if firefox:
        driver.set_context("chrome")
        driver.execute_script("gBrowser.selectedTab = gBrowser.addTab(arguments[0], {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()});", url)
        driver.set_context("content")
    else:
        driver.switch_to.new_window("tab"); driver.get(url)
    time.sleep(1.5)
    new = [h for h in driver.window_handles if h not in before]
    driver.switch_to.window(new[0])
    return new[0]


def read_status(driver):
    dts = [e.text for e in driver.find_elements(By.CSS_SELECTOR, "dt")]
    dds = [e.text for e in driver.find_elements(By.CSS_SELECTOR, "dd")]
    return dict(zip(dts, dds))


def run(args):
    tmp = tempfile.mkdtemp(prefix="klisht-e2e-")
    pages, page_port = start_pages()
    # backend A: does NOT allow the extension origin; backend B: allows it
    ext_dir = ROOT / ("dist/firefox" if args.browser == "firefox" else "dist/chrome")
    if args.browser == "firefox":
        opts = webdriver.FirefoxOptions()
        opts.binary_location = args.binary
        opts.set_preference("network.dns.localDomains", ",".join(HOSTS))
        opts.set_preference("browser.shell.checkDefaultBrowser", False)
        opts.set_preference("datareporting.policy.dataSubmissionEnabled", False)
        driver = webdriver.Firefox(options=opts, service=webdriver.FirefoxService(executable_path=args.driver))
        driver.install_addon(str(ext_dir), temporary=True)
        time.sleep(1)
        ext_uuid = discover_firefox_uuid(driver)  # random per profile: discovered, never hardcoded
        origin = ext_base = f"moz-extension://{ext_uuid}"
        xclass = "firefox"
    else:
        opts = webdriver.ChromeOptions()
        opts.binary_location = args.binary
        for a in ["--no-sandbox", "--disable-dev-shm-usage", f"--user-data-dir={tmp}/chrome-profile", "--no-first-run",
                  f"--load-extension={ext_dir}", f"--disable-extensions-except={ext_dir}",
                  "--disable-features=DisableLoadExtensionCommandLineSwitch",
                  "--host-resolver-rules=" + ", ".join(f"MAP {h} 127.0.0.1" for h in HOSTS), "--window-size=1100,800"]:
            opts.add_argument(a)
        opts.add_experimental_option("excludeSwitches", ["disable-extensions", "enable-automation"])
        driver = webdriver.Chrome(options=opts, service=webdriver.ChromeService(executable_path=args.driver))
        origin = ext_base = f"chrome-extension://{CHROME_ID}"
        xclass = "chrom"
    pa, port_a = start_backend(tmp, [])        # backend A: does NOT allow the extension origin
    pb, port_b = start_backend(tmp, [origin])  # backend B: allows exactly the discovered origin
    log(f"pages :{page_port}  backend A :{port_a}  backend B :{port_b}  extension origin: {origin}")
    results = {"checks": []}

    def check(name, ok, detail=""):
        results["checks"].append((name, bool(ok), detail)); log(f"{'PASS' if ok else 'FAIL'}  {name}  {detail}")

    try:
        log(f"browser: {driver.capabilities.get('browserName')} {driver.capabilities.get('browserVersion')}")
        time.sleep(2)
        win = browser_window(xclass)
        check("browser window visible to X (real focus testable)", win is not None, f"window={win}")
        x("windowfocus", win) if win else None

        # ---- configure through the extension's OWN options page (against backend A first) ----
        main = driver.current_window_handle
        firefox = args.browser == "firefox"

        def configure(port, send=False):
            """Use the extension's own options page. Returns (save message, status table)."""
            tab = open_ext_page(driver, f"{ext_base}/options.html", firefox)
            url = driver.find_element(By.ID, "apiBaseUrl"); url.clear(); url.send_keys(f"http://127.0.0.1:{port}/api/v1")
            tok = driver.find_element(By.ID, "token"); tok.clear(); tok.send_keys(TOKEN)
            driver.find_element(By.ID, "save").click(); time.sleep(2)
            msg = driver.find_element(By.ID, "message").text
            if send:
                driver.find_element(By.ID, "flush").click(); time.sleep(2.5)
            status = read_status(driver)
            status["__origin_shown"] = driver.find_element(By.ID, "origin").text
            driver.close(); driver.switch_to.window(main)
            return msg, status

        msg, shown = configure(port_a)
        check("options page saved settings", msg.startswith("Saved"), msg)
        check("origin shown on the options page equals the browser's real extension origin",
              shown.get("__origin_shown") == origin, f"{shown.get('__origin_shown')} vs {origin}")
        x("windowfocus", win)

        # ---- browse: scripted foreground timeline ----
        base = f":{page_port}/"
        driver.get(f"http://alpha.example.test{base}"); mark("A: alpha foreground", "alpha.example.test"); time.sleep(4)
        driver.switch_to.new_window("tab"); tab2 = driver.current_window_handle
        driver.get(f"http://beta.example.test{base}"); mark("B: new tab beta foreground", "beta.example.test"); time.sleep(4)
        driver.switch_to.window(main); mark("C: switched back to alpha tab", "alpha.example.test"); time.sleep(3)
        def active_name():
            return x("getactivewindow", "getwindowname") or "(none)"

        def wait_active(predicate, label, timeout=10):
            end = time.time() + timeout
            while time.time() < end:
                if predicate(active_name()):
                    return True
                time.sleep(0.1)
            log(f"!! X focus never reached: {label} (active={active_name()!r})")
            return False

        log(f"X active window before blur: {active_name()!r}")
        blur = subprocess.Popen(["xeyes", "-geometry", "200x200+700+100"]); time.sleep(1.0)
        beye = x("search", "--onlyvisible", "--class", "xeyes").split()
        log(f"xeyes window ids: {beye}")
        if beye: x("windowactivate", beye[-1]); x("windowfocus", beye[-1])
        blurred = wait_active(lambda n: "xeyes" in n.lower() or "eyes" in n.lower(), "xeyes")
        check("X focus really moved away from the browser", blurred, active_name())
        # NOTE: document.hasFocus() is deliberately NOT used. Whether the browser honoured the OS-level blur is
        # decided below from what the extension recorded (backend durations), see focus_diagnostic.py for the API view.
        mark("D: another application has X focus", None, alt="alpha.example.test"); time.sleep(5)
        x("windowfocus", win)
        regained = wait_active(lambda n: "eyes" not in n.lower(), "browser")
        check("X focus really returned to the browser", regained, active_name())
        mark("E: browser focus regained (alpha tab)", "alpha.example.test"); time.sleep(3)
        driver.get(f"http://khanacademy.org{base}"); mark("F: navigated to khanacademy.org", "khanacademy.org"); time.sleep(3)
        driver.get("about:blank"); mark("G: about:blank (internal, must not be tracked)", None); time.sleep(3)
        driver.get(f"http://127.0.0.1{base}"); mark("H: 127.0.0.1 (IP, must not be tracked)", None); time.sleep(3)
        driver.switch_to.window(tab2); mark("I: switched to the beta tab again", "beta.example.test"); time.sleep(3)
        driver.close(); driver.switch_to.window(main); mark("J: closed beta tab -> first tab (127.0.0.1, IP: not tracked) foreground", None); time.sleep(3)
        states.append((time.time(), None)); states_alt.append((time.time(), None))  # end of the scripted browsing
        blur.terminate()

        # ---- delivery: backend A rejects the origin; backend B accepts it ----
        msg, st = configure(port_a, send=True)
        log(f"status after send to backend A: {st}")
        check("backend A (origin not allowed): delivery rejected as auth/403 and events retained",
              st.get("Last result", "").startswith("auth") and "403" in st.get("Last result", "") and st.get("Pending events", "0") != "0", st.get("Last result", ""))
        check("backend A stored nothing", len(activities(port_a)) == 0)

        msg, st = configure(port_b, send=True)
        log(f"status after send to backend B: {st}")
        check("backend B (origin allowed): delivered, queue empty", st.get("Last result", "").startswith("ok") and st.get("Pending events") == "0", str(st))

        # ---- verify what the backend stored ----
        rows = sorted(activities(port_b), key=lambda r: r["started_at"])
        for r in rows: log(f"  stored: {r['domain']:<22} {r['duration_seconds']:>3}s  {r['category']:<13} {r['classification_source']:<7} browser={r['browser']}")
        by = {}
        for r in rows: by[r["domain"]] = by.get(r["domain"], 0) + r["duration_seconds"]
        def expect(timeline_states):
            out = {}
            for (t_a, st), (t_b, _) in zip(timeline_states, timeline_states[1:]):
                if st: out[st] = out.get(st, 0) + (t_b - t_a)
            return out
        excl, incl = expect(states), expect(states_alt)
        got_alpha = by.get("alpha.example.test", 0)
        blur_honored = abs(got_alpha - excl["alpha.example.test"]) <= abs(got_alpha - incl["alpha.example.test"])
        expected = excl if blur_honored else incl
        log(f"alpha recorded {got_alpha}s; blur-honoured hypothesis {excl['alpha.example.test']:.1f}s, blur-ignored hypothesis {incl['alpha.example.test']:.1f}s "
            f"-> the browser {'HONOURED' if blur_honored else 'did NOT report'} the OS-level blur")
        log("expected from the script's own timeline: " + ", ".join(f"{k}={v:.1f}s" for k, v in expected.items()))
        for domain, exp in expected.items():
            got = by.get(domain, 0)
            check(f"{domain}: recorded {got}s vs expected {exp:.1f}s (+-3.5s)", abs(got - exp) <= 3.5)
        if args.expect_blur_honored:
            check("OS-level blur was honoured (required for this browser by --expect-blur-honored)", blur_honored)
        check("khanacademy.org classified learning by the backend (rule)",
              any(r["domain"] == "khanacademy.org" and r["category"] == "learning" and r["classification_source"] == "rule" for r in rows))
        check("no event for 127.0.0.1, about:blank or the extension page",
              all(r["domain"] in HOSTS for r in rows), str(sorted({r["domain"] for r in rows})))
        check("no overlapping sessions", all(rows[i]["ended_at"] <= rows[i + 1]["started_at"] for i in range(len(rows) - 1)))
        check("event.browser is the build target", all(r["browser"] == args.browser for r in rows), str({r["browser"] for r in rows}))
        blob = json.dumps(rows)
        check("backend rows contain no URL/title/content", not any(s in blob for s in ["SECRET", "http", "password", page_port.__str__()]))
        total, exp_total = sum(by.values()), sum(expected.values())
        check(f"total tracked {total}s vs expected {exp_total:.1f}s (internal/IP{'/blurred' if blur_honored else ''} periods excluded)", abs(total - exp_total) <= 4)
        results["blur_verified"] = blur_honored
    finally:
        try: driver.quit()
        except Exception: pass
        for p in (pa, pb): p.terminate()
        pages.shutdown()
    failed = [c for c in results["checks"] if not c[1]]
    log(f"RESULT: {len(results['checks']) - len(failed)}/{len(results['checks'])} checks passed; "
        f"OS-level blur {'VERIFIED (recorded durations exclude the blurred period)' if results.get('blur_verified') else 'NOT VERIFIED: the browser did not report it, so the blurred period was counted as foreground (see focus_diagnostic.py)'}")
    return 1 if failed else 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--browser", choices=["firefox", "chrome"], required=True)
    ap.add_argument("--binary", required=True); ap.add_argument("--driver", required=True)
    ap.add_argument("--expect-blur-honored", action="store_true", help="fail unless the OS-level blur was honoured (use for Chromium)")
    sys.exit(run(ap.parse_args()))

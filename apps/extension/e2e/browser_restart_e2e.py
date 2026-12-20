#!/usr/bin/env python3
"""
Real-browser restart check: the browser is killed (SIGKILL, like a crash/power loss)
while a page is in the foreground; after restarting with the same profile the open
session must be closed at its last heartbeat (NOT stretched over the downtime) and
delivered exactly once.

  python e2e/browser_restart_e2e.py --browser chrome --binary ... --driver ...
"""
import argparse, json, os, signal, subprocess, sys, tempfile, time
from pathlib import Path
from selenium import webdriver
from selenium.webdriver.common.by import By

sys.path.insert(0, str(Path(__file__).parent))
import browser_e2e as e  # reuse helpers (backend, pages, ext page opener)

DOWNTIME_S = 25


def launch(args, profile, ext_dir, host_rules):
    if args.browser == "firefox":
        o = webdriver.FirefoxOptions(); o.binary_location = args.binary
        o.add_argument("-profile"); o.add_argument(profile)
        o.set_preference("network.dns.localDomains", ",".join(e.HOSTS))
        d = webdriver.Firefox(options=o, service=webdriver.FirefoxService(executable_path=args.driver))
        d.install_addon(str(ext_dir), temporary=True)  # temporary add-ons must be re-installed after a restart
        time.sleep(1)
        return d, "firefox", d.capabilities.get("moz:processID")
    o = webdriver.ChromeOptions(); o.binary_location = args.binary
    for a in ["--no-sandbox", "--disable-dev-shm-usage", f"--user-data-dir={profile}", "--no-first-run",
              f"--load-extension={ext_dir}", f"--disable-extensions-except={ext_dir}",
              "--disable-features=DisableLoadExtensionCommandLineSwitch", "--host-resolver-rules=" + host_rules]:
        o.add_argument(a)
    o.add_experimental_option("excludeSwitches", ["disable-extensions", "enable-automation"])
    d = webdriver.Chrome(options=o, service=webdriver.ChromeService(executable_path=args.driver))
    # main browser process = the one with our profile and without --type=
    out = subprocess.run(["ps", "-eo", "pid,args"], capture_output=True, text=True).stdout.splitlines()
    pids = [int(l.split()[0]) for l in out if f"--user-data-dir={profile}" in l and "--type=" not in l and "chromedriver" not in l]
    return d, "chrom", pids[0] if pids else None


def run(args):
    tmp = tempfile.mkdtemp(prefix="klisht-restart-")
    profile = os.path.join(tmp, "profile"); os.makedirs(profile)
    pages, page_port = e.start_pages()
    firefox = args.browser == "firefox"
    ext_dir = e.ROOT / ("dist/firefox" if firefox else "dist/chrome")
    host_rules = ", ".join(f"MAP {h} 127.0.0.1" for h in e.HOSTS)
    checks = []

    def check(name, ok, detail=""):
        checks.append(bool(ok)); e.log(f"{'PASS' if ok else 'FAIL'}  {name}  {detail}")

    def configure_and_status(driver, main, send=False):
        open_page = e.open_ext_page(driver, f"{ext_base}/options.html", firefox)
        u = driver.find_element(By.ID, "apiBaseUrl"); u.clear(); u.send_keys(f"http://127.0.0.1:{port}/api/v1")
        t = driver.find_element(By.ID, "token"); t.clear(); t.send_keys(e.TOKEN)
        driver.find_element(By.ID, "save").click(); time.sleep(2)
        if send:
            driver.find_element(By.ID, "flush").click(); time.sleep(2.5)
        st = e.read_status(driver)
        driver.close(); driver.switch_to.window(main)
        return st

    try:
        # ---- run 1: browse, then crash ----
        d, xclass, pid = launch(args, profile, ext_dir, host_rules)
        e.log(f"run 1: {d.capabilities.get('browserName')} {d.capabilities.get('browserVersion')} pid={pid}")
        # the Firefox UUID is random per profile: discover it, then allow exactly that origin on the backend
        origin = ext_base = f"moz-extension://{e.discover_firefox_uuid(d)}" if firefox else f"chrome-extension://{e.CHROME_ID}"
        backend, port = e.start_backend(tmp, [origin])
        e.log(f"run 1 extension origin: {origin}")
        time.sleep(2); win = e.browser_window(xclass); e.x("windowfocus", win)
        main = d.current_window_handle
        configure_and_status(d, main)
        d.get(f"http://alpha.example.test:{page_port}/"); started = time.time()
        e.log("alpha page in the foreground"); time.sleep(8)
        killed = time.time()
        os.kill(pid, signal.SIGKILL); e.log(f"browser SIGKILLed after {killed - started:.1f}s of foreground")
        try: d.quit()
        except Exception: pass
        time.sleep(DOWNTIME_S); e.log(f"browser stayed down {DOWNTIME_S}s")
        if not firefox:  # diagnostic: what actually reached the disk before the SIGKILL?
            db = Path(profile) / "Default/Local Extension Settings" / e.CHROME_ID
            blob = b"".join(f.read_bytes() for f in sorted(db.glob("*")) if f.is_file() and f.suffix in (".log", ".ldb"))
            import re
            txt = blob.decode("latin-1")
            for m in re.finditer(r'tracker\.current.{0,260}', txt):
                e.log("  disk record: " + re.sub(r"[^\x20-\x7e]+", " ", m.group(0))[:230])
            e.log(f"on disk after SIGKILL: files={[f.name for f in db.glob('*')]} alpha-domain-present={b'alpha.example.test' in blob} tracker.current-present={b'tracker.current' in blob}")
        check("nothing was delivered while the browser was down", len(e.activities(port)) == 0)

        # ---- run 2: restart with the same profile ----
        d, xclass, pid = launch(args, profile, ext_dir, host_rules)
        e.log("run 2: browser restarted with the same profile"); time.sleep(4)
        if firefox:
            again = f"moz-extension://{e.discover_firefox_uuid(d)}"
            check("Firefox keeps the same moz-extension UUID after a restart with the same profile", again == origin, f"{origin} -> {again}")
        main = d.current_window_handle
        win = e.browser_window(xclass); e.x("windowfocus", win)
        d.get(f"http://beta.example.test:{page_port}/"); time.sleep(1)  # restarted browser shows something else
        # open options WITHOUT overwriting settings: read pending first, then send
        open_page = e.open_ext_page(d, f"{ext_base}/options.html", firefox)
        api = "browser" if firefox else "chrome"
        js = ("const cb=arguments[arguments.length-1]; API.storage.local.get(null).then(a=>cb(Object.fromEntries("
              "Object.entries(a).filter(([k])=>k!=='settings').map(([k,v])=>[k, k.startsWith('evt:')?{domain:v.domain,start:v.started_at,end:v.ended_at}:v]))))").replace("API", api)
        dump = d.execute_async_script(js)
        e.log("storage.local after restart (settings omitted): " + json.dumps(dump)[:900])
        st = e.read_status(d)
        e.log(f"queue after restart: pending={st.get('Pending events')} last={st.get('Last result')}")
        check("the interrupted session survived the crash in the local queue (alpha + the 1 s beta page seen after restart = 2 pending)", st.get("Pending events") == "2", str(st.get("Pending events")))
        d.find_element(By.ID, "flush").click(); time.sleep(3)
        st = e.read_status(d)
        check("delivered after the restart, queue empty", st.get("Pending events") == "0" and st.get("Last result", "").startswith("ok"), str(st))
        d.close(); d.switch_to.window(main)

        rows = [r for r in e.activities(port) if r["domain"] == "alpha.example.test"]
        for r in e.activities(port): e.log(f"  stored: {r['domain']:<20} {r['duration_seconds']:>3}s {r['started_at']} -> {r['ended_at']}")
        check("exactly one alpha event (no duplicate from re-closing after the crash)", len(rows) == 1, str(len(rows)))
        if rows:
            dur = rows[0]["duration_seconds"]
            check(f"alpha duration {dur}s reflects the ~{killed - started:.0f}s before the crash, NOT the {DOWNTIME_S}s downtime",
                  4 <= dur <= (killed - started) + 1, f"{dur}s")
        check("no event was invented for the downtime", all(r["duration_seconds"] < 20 for r in e.activities(port)))
        try: d.quit()
        except Exception: pass
    finally:
        try: backend.terminate()
        except NameError: pass
        pages.shutdown()
    e.log(f"RESULT: {sum(checks)}/{len(checks)} checks passed")
    return 0 if all(checks) else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--browser", choices=["firefox", "chrome"], required=True)
    ap.add_argument("--binary", required=True); ap.add_argument("--driver", required=True)
    sys.exit(run(ap.parse_args()))

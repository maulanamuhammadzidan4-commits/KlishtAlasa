#!/usr/bin/env python3
"""
Real-browser storage-failure check (Chromium has a real 10 MB quota). Fills storage.local until a new
event no longer fits, runs sessions, and verifies that the failure is EXPLICIT (health error + toolbar
badge), that no finished session is lost, and that everything is persisted once space is freed.
Firefox has no quota to exhaust: only the badge/health API is checked there.

  python e2e/storage_failure_e2e.py --browser chrome --binary ... --driver ...
"""
import argparse, sys, tempfile, time
from pathlib import Path
from selenium import webdriver

sys.path.insert(0, str(Path(__file__).parent))
import browser_e2e as e

results = []


def record(name, status, detail=""):
    results.append(status)
    e.log(f"{status:<12} {name}  {detail}")


def run(args):
    firefox = args.browser == "firefox"
    api = "browser" if firefox else "chrome"
    tmp = tempfile.mkdtemp(prefix="klisht-storage-")
    pages, port = e.start_pages(); base = f":{port}/"
    ext_dir = e.ROOT / ("dist/firefox" if firefox else "dist/chrome")
    if firefox:
        o = webdriver.FirefoxOptions(); o.binary_location = args.binary
        o.set_preference("network.dns.localDomains", ",".join(e.HOSTS))
        d = webdriver.Firefox(options=o, service=webdriver.FirefoxService(executable_path=args.driver))
        d.install_addon(str(ext_dir), temporary=True); time.sleep(1)
        ext_base = f"moz-extension://{e.discover_firefox_uuid(d)}"
    else:
        o = webdriver.ChromeOptions(); o.binary_location = args.binary
        for a in ["--no-sandbox", "--disable-dev-shm-usage", f"--user-data-dir={tmp}/p", "--no-first-run",
                  f"--load-extension={ext_dir}", f"--disable-extensions-except={ext_dir}",
                  "--disable-features=DisableLoadExtensionCommandLineSwitch",
                  "--host-resolver-rules=" + ", ".join(f"MAP {h} 127.0.0.1" for h in e.HOSTS)]:
            o.add_argument(a)
        o.add_experimental_option("excludeSwitches", ["disable-extensions", "enable-automation"])
        d = webdriver.Chrome(options=o, service=webdriver.ChromeService(executable_path=args.driver))
        ext_base = f"chrome-extension://{e.CHROME_ID}"

    def call(js):
        return d.execute_async_script("const cb=arguments[arguments.length-1]; (async()=>{" + js.replace("API", api) + "})().then(cb)")

    def health():
        return call("const r = await API.runtime.sendMessage({type:'get-health'}); return r.health")

    def badge():
        return call("return await API.action.getBadgeText({})")

    def events():
        return call("""const all = await API.storage.local.get(null);
          return Object.entries(all).filter(([k]) => k.startsWith('evt:')).map(([, v]) => v)
            .sort((a, b) => a.started_at.localeCompare(b.started_at))
            .map(v => ({domain: v.domain, s: (Date.parse(v.ended_at) - Date.parse(v.started_at)) / 1000, id: v.event_id}))""")

    try:
        time.sleep(2)
        d.get(f"http://alpha.example.test{base}")
        d.switch_to.new_window("window")
        e.open_ext_page(d, f"{ext_base}/options.html", firefox)
        me = call("return (await API.windows.getCurrent()).id")
        w1 = next(w["id"] for w in call("return await API.windows.getAll()") if w["id"] != me)

        h = health()
        record("baseline: health is ok, badge empty", "PASS" if h["level"] == "ok" and badge() == "" else "FAIL", f"level={h['level']} badge={badge()!r}")
        call("await API.action.setBadgeText({text: '!'}); return 1")
        record("toolbar action/badge API is usable in this browser", "PASS" if badge() == "!" else "FAIL", f"badge={badge()!r}")
        call("await API.action.setBadgeText({text: ''}); return 1")

        if firefox:
            record("storage quota exhaustion", "NOT VERIFIED", "Firefox 162 reports no quota and accepted a 12 MB write; the failure path cannot be provoked here (covered by fake-browser unit tests only)")
        else:
            call("""const a = API.storage.local; const used = await a.getBytesInUse(null);
              const n = a.QUOTA_BYTES - used - 100 - 'filler'.length - 2;   // leave ~100 bytes: an event (~220 B) will not fit
              await a.set({filler: 'x'.repeat(n)}); return n""")
            call(f"await API.windows.update({w1}, {{focused: true}}); return 1"); time.sleep(5)
            tab = call(f"return (await API.tabs.query({{windowId: {w1}, active: true}}))[0].id")
            for host in ("beta.example.test", "khanacademy.org"):
                call(f"await API.tabs.update({tab}, {{url: 'http://{host}{base}'}}); return 1"); time.sleep(5)
            call(f"await API.windows.update({me}, {{focused: true}}); return 1"); time.sleep(4)

            h = health()
            err_text = (h["tracker"]["writeError"] or "")
            ok = h["level"] == "error" and "quota" in err_text.lower() and h["tracker"]["unpersistedEvents"] >= 3
            record("quota exceeded is EXPLICIT: health=error, real browser error text, sessions held in memory", "PASS" if ok else "FAIL",
                   f"level={h['level']} error={err_text!r} unpersisted={h['tracker']['unpersistedEvents']}")
            record("toolbar badge shows the problem", "PASS" if badge() == "!" else "FAIL", f"badge={badge()!r}; first issue: {h['issues'][0][:90]!r}")
            record("no finished session was lost or persisted twice while storage was full", "PASS" if len(events()) == 0 else "FAIL", f"stored events={len(events())} (all held in memory)")

            call("await API.storage.local.remove('filler'); return 1"); time.sleep(8)   # next poll writes the backlog
            ev = events(); h = health()
            ok = (len(ev) == 3 and len({x['id'] for x in ev}) == 3 and [x['domain'] for x in ev] == ["alpha.example.test", "beta.example.test", "khanacademy.org"]
                  and all(3 <= x['s'] <= 9 for x in ev))
            record("after space is freed every session is persisted once, with sane durations", "PASS" if ok else "FAIL", f"events={[(x['domain'], x['s']) for x in ev]}")
            record("health and badge recover", "PASS" if h["level"] == "ok" and badge() == "" else "FAIL", f"level={h['level']} badge={badge()!r}")
    finally:
        try: d.quit()
        except Exception: pass
        pages.shutdown()
    e.log(f"RESULT [{args.browser}]: PASS={results.count('PASS')} FAIL={results.count('FAIL')} NOT VERIFIED={results.count('NOT VERIFIED')}")
    return 1 if "FAIL" in results else 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--browser", choices=["firefox", "chrome"], required=True)
    ap.add_argument("--binary", required=True); ap.add_argument("--driver", required=True)
    sys.exit(run(ap.parse_args()))

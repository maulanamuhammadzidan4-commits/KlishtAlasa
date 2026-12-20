#!/usr/bin/env python3
"""
Focus diagnostic: does the browser's WebExtension API report window focus correctly, and does the
tracker follow it? Every stage ends as exactly one of:

  PASS          behaviour observed and correct
  FAIL          behaviour observed and wrong (exit code 1)
  NOT VERIFIED  the environment could not produce/observe the condition; this is NOT a pass

Truth sources are never `document.hasFocus()`. Per stage we read, from an extension page running in a
second (reader) window: `windows.getAll()` (the focused/state flags the tracker itself uses), the
tracker's persisted state (`tracker.current`) and the stored events. The X server (xdotool) is the
independent oracle for "another application really has focus".

  python e2e/focus_diagnostic.py --browser firefox --binary ... --driver ...
"""
import argparse, json, subprocess, sys, tempfile, time
from pathlib import Path

from selenium import webdriver

sys.path.insert(0, str(Path(__file__).parent))
import browser_e2e as e

results = []  # (stage, status, detail)


def record(stage, status, detail=""):
    results.append((stage, status, detail))
    e.log(f"{status:<12} {stage}  {detail}")


def run(args):
    firefox = args.browser == "firefox"
    api_name = "browser" if firefox else "chrome"
    tmp = tempfile.mkdtemp(prefix="klisht-focus-")
    pages, port = e.start_pages()
    base = f":{port}/"
    ext_dir = e.ROOT / ("dist/firefox" if firefox else "dist/chrome")

    if firefox:
        o = webdriver.FirefoxOptions(); o.binary_location = args.binary
        o.set_preference("network.dns.localDomains", ",".join(e.HOSTS))
        d = webdriver.Firefox(options=o, service=webdriver.FirefoxService(executable_path=args.driver))
        d.install_addon(str(ext_dir), temporary=True); time.sleep(1)
        ext_base = f"moz-extension://{e.discover_firefox_uuid(d)}"
        xclass = "firefox"
    else:
        o = webdriver.ChromeOptions(); o.binary_location = args.binary
        for a in ["--no-sandbox", "--disable-dev-shm-usage", f"--user-data-dir={tmp}/profile", "--no-first-run",
                  f"--load-extension={ext_dir}", f"--disable-extensions-except={ext_dir}",
                  "--disable-features=DisableLoadExtensionCommandLineSwitch",
                  "--host-resolver-rules=" + ", ".join(f"MAP {h} 127.0.0.1" for h in e.HOSTS)]:
            o.add_argument(a)
        o.add_experimental_option("excludeSwitches", ["disable-extensions", "enable-automation"])
        d = webdriver.Chrome(options=o, service=webdriver.ChromeService(executable_path=args.driver))
        ext_base = f"chrome-extension://{e.CHROME_ID}"
        xclass = "chrom"

    def call(js):
        return d.execute_async_script("const cb=arguments[arguments.length-1]; (async()=>{" + js.replace("API", api_name) + "})().then(cb)")

    def snap():
        """What the tracker sees (windows.getAll flags) and what it persisted."""
        return call("""
          const w = await API.windows.getAll();
          const all = await API.storage.local.get(null);
          const events = Object.entries(all).filter(([k]) => k.startsWith('evt:')).map(([, v]) => v)
            .sort((a, b) => a.started_at.localeCompare(b.started_at));
          const cur = all['tracker.current'] || null;
          return {windows: w.map(v => ({id: v.id, focused: v.focused, state: v.state})),
                  current: cur && cur.domain,
                  events: events.map(v => ({domain: v.domain, s: Date.parse(v.started_at), e: Date.parse(v.ended_at), id: v.event_id}))};
        """)

    def focus(win_id):
        call(f"await API.windows.update({win_id}, {{focused: true}}); return 1")

    def secs(ev):
        return (ev["e"] - ev["s"]) / 1000

    flags = lambda s: {w["id"]: w["focused"] for w in s["windows"]}
    try:
        e.log(f"browser: {d.capabilities.get('browserName')} {d.capabilities.get('browserVersion')}")
        time.sleep(2)
        w1_handle = d.current_window_handle
        d.get(f"http://alpha.example.test{base}")                 # W1: tracked page
        d.switch_to.new_window("window")                          # W2: reader (extension page = untracked)
        e.open_ext_page(d, f"{ext_base}/options.html", firefox)
        me = call("return (await API.windows.getCurrent()).id")
        w1 = next(w["id"] for w in snap()["windows"] if w["id"] != me)
        e.log(f"windows: W1(alpha)={w1}  W2(reader)={me}")
        ALPHA = "alpha.example.test"

        # --- A: API focus flags follow a focus hand-over between browser windows
        focus(w1); time.sleep(6); s = snap()
        ok = flags(s).get(w1) is True and flags(s).get(me) is False and s["current"] == ALPHA
        record("A  windows.getAll() flags follow focus; tracker opens a session for the focused window's tab",
               "PASS" if ok else "FAIL", f"flags={flags(s)} tracker.current={s['current']}")

        # --- B: focus moves away -> session stops, duration does not grow
        focus(me); time.sleep(1.5); s1 = snap(); time.sleep(9); s2 = snap()
        ev1 = [x for x in s1["events"] if x["domain"] == ALPHA]; ev2 = [x for x in s2["events"] if x["domain"] == ALPHA]
        ok = (flags(s1).get(w1) is False and s1["current"] is None and len(ev1) == 1 and ev1 == ev2)
        record("B  focus leaves the tracked window: session closed, duration frozen for the next 9 s",
               "PASS" if ok else "FAIL", f"flags={flags(s1)} current={s1['current']} events={[round(secs(x),1) for x in ev2]}s")
        d1 = secs(ev2[0]) if ev2 else None

        # --- C: focus returns -> NEW session, no overlap
        focus(w1); time.sleep(5); focus(me); time.sleep(1.5); s = snap()
        evs = [x for x in s["events"] if x["domain"] == ALPHA]
        ok = (len(evs) == 2 and evs[0]["id"] != evs[1]["id"] and evs[1]["s"] >= evs[0]["e"] and 3 <= secs(evs[1]) <= 8)
        record("C  focus returns: a new session (new event id), no overlap",
               "PASS" if ok else "FAIL", f"durations={[round(secs(x),1) for x in evs]}s")

        # --- D: focused window minimized (Firefox: focused flag stays true and no event fires)
        focus(w1); time.sleep(4)
        call(f"await API.windows.update({w1}, {{state: 'minimized'}}); return 1"); time.sleep(6); s = snap()
        w1info = next(w for w in s["windows"] if w["id"] == w1)
        evs = [x for x in s["events"] if x["domain"] == ALPHA]
        stopped = s["current"] is None and len(evs) == 3 and secs(evs[2]) <= 8
        note = f"W1 state={w1info['state']} focused-flag={w1info['focused']}"
        record("D  focused window minimized: tracker stops within one poll, nothing counted while minimized",
               "PASS" if stopped else "FAIL", f"{note}; events={[round(secs(x),1) for x in evs]}s current={s['current']}")
        call(f"await API.windows.update({w1}, {{state: 'normal'}}); await API.windows.update({me}, {{focused: true}}); return 1"); time.sleep(2)

        # --- E: the focused window is closed
        n = call(f"const w = await API.windows.create({{url: 'http://beta.example.test{base}'}}); return w.id")
        time.sleep(5); s = snap()
        opened = s["current"] == "beta.example.test"
        call(f"await API.windows.remove({n}); return 1"); time.sleep(5); s = snap()
        beta = [x for x in s["events"] if x["domain"] == "beta.example.test"]
        # the browser decides where focus goes after a close; the tracker must follow the API flags
        fl = flags(s); expected_current = ALPHA if fl.get(w1) else None
        ok = opened and len(beta) == 1 and 3 <= secs(beta[0]) <= 9 and s["current"] == expected_current
        record("E  focused window closed: its session ends at once and the tracker follows wherever the browser hands focus",
               "PASS" if ok else "FAIL",
               f"opened={opened} beta={[round(secs(x),1) for x in beta]}s flags={fl} current={s['current']} (expected {expected_current})")

        # --- F: another APPLICATION takes OS focus
        focus(w1); time.sleep(5)
        term = subprocess.Popen(["xterm", "-geometry", "40x10+700+300"]); time.sleep(1.5)
        tid = (e.x("search", "--onlyvisible", "--class", "xterm").split() or [None])[-1]
        if tid:
            e.x("windowactivate", tid); e.x("windowfocus", tid)
        time.sleep(1.5)
        x_oracle = bool(tid) and e.x("getactivewindow") == tid
        s = snap(); fl = flags(s)
        e.log(f"F: X oracle says xterm active={x_oracle}; browser API flags={fl}; tracker.current={s['current']}")
        if not x_oracle:
            record("F  OS-level blur (another application focused)", "NOT VERIFIED",
                   "harness could not move X focus away from the browser; nothing was tested")
        elif any(fl.values()):
            record("F  OS-level blur (another application focused)", "NOT VERIFIED",
                   f"X focus really moved (oracle), but windows.getAll() still reports focused={fl}: the browser did not signal "
                   f"OS-level focus loss in this environment, so the tracker (which follows that API) cannot be shown to stop. "
                   f"tracker.current={s['current']}")
        else:
            time.sleep(8); s2 = snap()
            evs = [x for x in s2["events"] if x["domain"] == ALPHA]
            ok = s2["current"] is None and evs and secs(evs[-1]) <= 9
            record("F  OS-level blur (another application focused)", "PASS" if ok else "FAIL",
                   f"flags={fl} current={s2['current']} last alpha session={round(secs(evs[-1]),1) if evs else None}s (focused ~5 s before blur)")
        term.terminate()
    finally:
        try: d.quit()
        except Exception: pass
        pages.shutdown()

    counts = {k: sum(1 for r in results if r[1] == k) for k in ("PASS", "FAIL", "NOT VERIFIED")}
    e.log(f"RESULT [{args.browser}]: PASS={counts['PASS']} FAIL={counts['FAIL']} NOT VERIFIED={counts['NOT VERIFIED']}")
    for stage, status, _ in results:
        print(f"   {status:<12} {stage}")
    return 1 if counts["FAIL"] else 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--browser", choices=["firefox", "chrome"], required=True)
    ap.add_argument("--binary", required=True); ap.add_argument("--driver", required=True)
    sys.exit(run(ap.parse_args()))

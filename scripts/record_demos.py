"""Record the README's demo GIFs on this repository's own fixture pages.

  python scripts/record_demos.py fill                 -> docs/img/fill.gif
  python scripts/record_demos.py track --api <url> --app <url>
                                                      -> docs/img/track.gif (needs a local YoungNug stack, see below)

The built extension is loaded unpacked into headless Chromium. Nothing leaves the machine:

  * fixture pages are served from tests/ext_fixtures on 127.0.0.1, read-only;
  * every request to any other origin is aborted (see allow_request and install_guard, pinned by
    tests/test_record_demos.py), so a recording can never reach a real site, and the browser resolves no host
    but localhost and 127.0.0.1 (RESOLVER_FENCE), which also holds the extension's own service worker;
  * the Fill scenario answers the extension's few API calls from a small stub on 127.0.0.1:8000 holding one
    invented student, Sam Taylor (sam.taylor.demo@example.com). It never uses a real or existing account.

The Track scenario (an Apply click on a fixture advert, the notice with its Undo, the tracker row and its facts) runs
the real worker against the real YoungNug server, so it needs a local stack you start yourself on 127.0.0.1, with a
fresh, invented account: Sam Taylor, sam.taylor.demo@example.com, never a real or existing one. --api is the stack's
server and --app its web app. Three environment variables (names set with --token-env, --session-env and --csrf-env)
hold that account's extension token, its web session cookie and that session's CSRF token; none is printed or stored.
The advert (tests/ext_fixtures/track_advert.html) is laid out as a Civil Service Jobs advert, the one job site whose
reader takes the job code from the page's address rather than the site's host. Tracking for that site is switched on
as a student switches it, by clicking Track my applications and then Civil Service Jobs on the Companion's options
page; the files the worker then registers for the site's host are registered on the fixture origin too, so the
site's real reader and Apply-click wiring run on the fixture page. The student's clicks are real clicks; nothing is
submitted anywhere.

Frames are screenshots of the fixture page with a caption bar drawn into the page; Pillow assembles the GIF.
Needs Playwright with Chromium and Pillow (`pip install pillow`).
"""

from __future__ import annotations

import argparse
import functools
import http.server
import io
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "tests" / "ext_fixtures"
EXTENSION = ROOT / "dist" / "extension" / "full"  # the full build: its host access stands in for the toolbar click
OUT = ROOT / "docs" / "img"
STUB_PORT = 8000  # the extension's default API address, which its manifest already allows
LOOPBACK = {"127.0.0.1", "localhost", "[::1]", "::1"}
MAX_BYTES = 5 * 1024 * 1024

STUDENT = {
    "contact": {"first_name": "Sam", "last_name": "Taylor", "email": "sam.taylor.demo@example.com",
                "phone": "07700 900123", "city": "Leeds", "postcode": "LS1 4AP"},
    "links": {"linkedin": "https://www.linkedin.com/in/sam-taylor-demo"},
}


def allow_request(url: str) -> bool:
    """True only for a page on this machine (and the browser's own internal and extension schemes)."""
    u = urlparse(url)
    if u.scheme in ("chrome-extension", "about", "data", "blob", "chrome", "devtools"):
        return True
    return u.scheme in ("http", "https", "ws") and (u.hostname or "") in LOOPBACK


def install_guard(context, aborted: list[str]) -> None:
    """Abort every request that is not for this machine, and remember what was refused."""

    def handler(route):
        url = route.request.url
        if allow_request(url):
            route.continue_()
        else:
            aborted.append(url)
            route.abort()

    context.route("**/*", handler)


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve_fixtures() -> tuple[http.server.ThreadingHTTPServer, int]:
    handler = functools.partial(_Quiet, directory=str(FIXTURES))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def serve_stub_api() -> http.server.ThreadingHTTPServer:
    """The few calls the Fill demo makes, answered for one invented student."""
    answers = {
        "/api/me": {"id": 1, "email": STUDENT["contact"]["email"], "name": "Sam Taylor"},
        "/api/profile": {"sections": STUDENT},
        "/api/extension/settings": {},
        "/api/jobs/match-url": {"match": None, "job": None},
    }

    class H(http.server.BaseHTTPRequestHandler):
        def _send(self, code: int, body: dict) -> None:
            data = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            self._send(200, answers.get(urlparse(self.path).path, {}))

        do_POST = do_PUT = do_GET

        def do_OPTIONS(self):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "*")
            self.send_header("Access-Control-Allow-Methods", "*")
            self.end_headers()

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", STUB_PORT), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


CAPTION_JS = """(text) => {
  let bar = document.getElementById('yn-demo-caption');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'yn-demo-caption';
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;padding:14px 20px;' +
      'background:#0a4c3a;color:#fff;font:600 20px/1.3 Inter,system-ui,sans-serif;pointer-events:none';
    document.documentElement.appendChild(bar);
  }
  bar.textContent = text;
}"""


def build_gif(frames: list[tuple[bytes, int]], path: Path, width: int = 800) -> int:
    from PIL import Image

    images, durations = [], []
    for png, ms in frames:
        im = Image.open(io.BytesIO(png)).convert("RGB")
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
        images.append(im.quantize(colors=96, method=Image.MEDIANCUT, dither=Image.NONE))
        durations.append(ms)
    path.parent.mkdir(parents=True, exist_ok=True)
    images[0].save(path, save_all=True, append_images=images[1:], duration=durations, loop=0, optimize=True)
    size = path.stat().st_size
    if size > MAX_BYTES:
        raise SystemExit(f"{path.name} is {size} bytes, over the 5 MB limit; lower the width or the colours")
    return size


# A second fence under the request guard: the browser resolves no host but localhost and 127.0.0.1, so a request
# the page guard cannot see (the extension's own service worker) cannot leave the machine either.
RESOLVER_FENCE = "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1"


def chromium_args(extension: Path) -> list[str]:
    return [f"--disable-extensions-except={extension}", f"--load-extension={extension}", RESOLVER_FENCE]


def launch(pw, extension: Path, profile: Path):
    return pw.chromium.launch_persistent_context(
        str(profile), channel="chromium", headless=True, viewport={"width": 1000, "height": 700},
        args=chromium_args(extension),
    )


def record_fill(out: Path, extension: Path) -> int:
    from playwright.sync_api import sync_playwright

    fixtures, port = serve_fixtures()
    stub = serve_stub_api()
    profile = Path(tempfile.mkdtemp(prefix="yn_demo_profile_"))
    aborted: list[str] = []
    try:
        with sync_playwright() as pw:
            ctx = launch(pw, extension, profile)
            install_guard(ctx, aborted)
            worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
            ext_id = worker.url.split("/")[2]
            worker.evaluate("chrome.storage.local.set({token: 'demo-token', apiBase: 'http://127.0.0.1:%d'})" % STUB_PORT)
            form = ctx.new_page()
            form.goto(f"http://127.0.0.1:{port}/plain_form.html")
            for extra in [pg for pg in ctx.pages if pg is not form]:  # the blank tab the browser opens with
                extra.close()
            frames: list[tuple[bytes, int]] = []

            def shot(caption: str, ms: int) -> None:
                form.evaluate(CAPTION_JS, caption)
                frames.append((form.screenshot(), ms))

            shot("1. Fill form, on the student's click", 1600)
            popup = ctx.new_page()
            popup.goto(f"chrome-extension://{ext_id}/popup.html")
            # The popup normally asks Chrome for the active tab; here it is opened as an ordinary tab, so
            # hand it the form's tab. The extension reads and writes the page exactly as it does from the toolbar.
            popup.evaluate(
                "async (u) => { const me = await chrome.tabs.getCurrent(); const tabs = await chrome.tabs.query({}); "
                "const t = tabs.find(x => x.id !== me.id); chrome.tabs.query = async () => [{...t, url: u, active: true}]; }",
                form.url)
            popup.locator("#apply").click()
            form.bring_to_front()
            form.get_by_role("button", name="Approve").first.wait_for(timeout=15000)
            shot("2. The review screen lists every guess", 2200)
            form.get_by_role("button", name="Approve").first.click()
            form.wait_for_timeout(1200)
            shot("3. Approve: written, outlined, read back", 2200)
            form.wait_for_timeout(800)
            shot("4. Filled, and not submitted. The student sends it.", 2400)
            submitted = form.evaluate("window.__submitted === true")
            ctx.close()
        if submitted:
            raise SystemExit("the fixture reports a submit; the recording is refused")
        size = build_gif(frames, out)
        print(f"{out.name}  {size} bytes, {len(frames)} frames; aborted off-machine requests: {len(aborted)}")
        return 0
    finally:
        fixtures.shutdown()
        stub.shutdown()
        shutil.rmtree(profile, ignore_errors=True)


# The Track demo's advert. Civil Service Jobs is the one job site whose reader takes the job code from the address
# it is given rather than from the site's own host, so its real reader, its real Apply-click wiring and the real
# worker run on a fixture page served from this machine.
TRACK_SITE = "civil_service"
TRACK_PAGE = "track_advert.html?jcode=4410417"
TRACK_TITLE = "Graduate Data Analyst"


def api_titles(api: str, token: str) -> list[str]:
    """The job titles in the demo student's tracker, read from the local stack with the demo account's token."""
    if (urlparse(api).hostname or "") not in LOOPBACK:
        raise SystemExit("the Track scenario reads the tracker on this machine only")
    req = urllib.request.Request(api.rstrip("/") + "/api/applications", headers={"Authorization": "Bearer " + token})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.loads(r.read().decode() or "{}")
    return [str(a.get("job_title") or "") for a in (data.get("applications") or [])]


def switch_site_on(ctx, worker, api: str, token: str, site: str, origin: str):
    """Sign the extension in to the local stack, then switch tracking on the way a student does: open the Companion's
    options page, click Track my applications, then the site's own switch, and wait until both read On and the worker
    has registered the site's script. The files the worker registered for the site's host are then registered on the
    fixture origin as well. Returns the files registered and the options page, left open for its frame."""
    worker.evaluate("async ([api, token]) => { await chrome.storage.local.set({ token, apiBase: api }); }",
                    [api, token])
    options = ctx.new_page()
    options.goto(f"chrome-extension://{urlparse(worker.url).hostname}/options.html")
    for switch in ("#track-master", f"#track-{site}"):
        button = options.locator(switch)
        button.scroll_into_view_if_needed()
        button.click()
        try:
            options.wait_for_function("(sel) => document.querySelector(sel).getAttribute('aria-checked') === 'true'",
                                      arg=switch, timeout=10000)
        except Exception:
            message = options.locator("#track-msg").inner_text().strip()
            raise SystemExit(f"the options page did not switch {switch} on ({message or 'no message'}); "
                             "the recording is refused")
    files = worker.evaluate(
        """async ([site, origin]) => {
          const id = YN_SITE_SCRIPT_PREFIX + site;
          let own;
          for (let i = 0; i < 40 && !own; i++) {
            [own] = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
            if (!own) await new Promise((r) => setTimeout(r, 250));
          }
          if (!own) throw new Error("the options page switched " + site + " on but no script is registered");
          const { tracking } = await chrome.storage.local.get("tracking");
          if (!tracking || !tracking.on || !tracking.sites || !tracking.sites[site]) {
            throw new Error("the stored switch does not say " + site + " is on");
          }
          await chrome.scripting.registerContentScripts([
            { id: "yn-demo-" + site, matches: [origin + "/*"], js: own.js, runAt: own.runAt },
          ]);
          return own.js;
        }""",
        [site, origin],
    )
    return files, options


def record_track(api: str, app: str, token_env: str, session_env: str, csrf_env: str, out: Path,
                 extension: Path) -> int:
    token = os.environ.get(token_env, "")
    session = os.environ.get(session_env, "")
    csrf = os.environ.get(csrf_env, "")
    if not (token and session and csrf):
        raise SystemExit(f"set {token_env}, {session_env} and {csrf_env} for the demo account (an invented "
                         "student, never a real account): its extension token, its web session cookie and that "
                         "session's CSRF token")
    for address in (api, app):
        if (urlparse(address).hostname or "") not in LOOPBACK:
            raise SystemExit("the Track scenario records against a stack on this machine only")
    if TRACK_TITLE in api_titles(api, token):
        raise SystemExit(f"the demo student already tracks {TRACK_TITLE!r}; start from a fresh copy of the demo "
                         "database")
    from playwright.sync_api import sync_playwright

    fixtures, port = serve_fixtures()
    origin = f"http://127.0.0.1:{port}"
    profile = Path(tempfile.mkdtemp(prefix="yn_demo_profile_"))
    aborted: list[str] = []
    try:
        with sync_playwright() as pw:
            ctx = launch(pw, extension, profile)
            install_guard(ctx, aborted)
            worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
            frames: list[tuple[bytes, int]] = []

            def shot(page, caption: str, ms: int) -> None:
                page.evaluate(CAPTION_JS, caption)
                frames.append((page.screenshot(), ms))

            files, options = switch_site_on(ctx, worker, api, token, TRACK_SITE, origin)
            print("switched on in the options page; site scripts on the fixture origin:", ", ".join(files))
            options.locator("#tracking-card").evaluate("e => e.scrollIntoView({ block: 'start' })")
            options.mouse.wheel(0, -16)
            options.wait_for_timeout(500)
            shot(options, "1. Tracking switched on for Civil Service Jobs, in the Companion's settings", 1800)
            advert = ctx.new_page()
            advert.goto(f"{origin}/{TRACK_PAGE}")
            for extra in [pg for pg in ctx.pages if pg is not advert]:  # the blank tab and the options page
                extra.close()
            advert.wait_for_timeout(1500)  # the site's scripts start at document_idle

            shot(advert, "2. The student clicks Apply on the site", 1400)
            advert.get_by_role("button", name="Apply now").click()
            for _ in range(40):  # the capture and the tracker row, through the real worker and server
                if TRACK_TITLE in api_titles(api, token):
                    break
                advert.wait_for_timeout(250)
            else:
                raise SystemExit("the Apply click did not reach the tracker; the recording is refused")
            advert.wait_for_timeout(900)  # the notice paints after the server answers
            shot(advert, "3. Added as Applied, with Undo", 1800)

            ctx.add_cookies([{"name": "YungNugToken", "value": session, "domain": urlparse(app).hostname,
                              "path": "/api/auth", "httpOnly": True, "secure": True, "sameSite": "Lax"}])
            tracker = ctx.new_page()
            tracker.add_init_script("localStorage.setItem('yn_csrf', %s); localStorage.setItem('yn_remember', '1');"
                                    % json.dumps(csrf))
            tracker.goto(app.rstrip("/") + "/applications")
            essential = tracker.get_by_role("button", name="Essential only")
            try:
                essential.click(timeout=5000)  # the cookie banner: the essential cookie only
            except Exception:
                pass
            card = tracker.get_by_text(TRACK_TITLE, exact=True).first
            card.wait_for(timeout=20000)
            card.scroll_into_view_if_needed()
            tracker.mouse.wheel(0, 120)
            tracker.wait_for_timeout(600)
            shot(tracker, "4. In the tracker straight away", 1800)
            card.click()
            dialog = tracker.get_by_role("dialog").first
            dialog.wait_for(timeout=10000)
            closing = dialog.get_by_text(re.compile(r"^Closing \d")).first
            closing.wait_for(timeout=10000)
            closing.evaluate("e => e.scrollIntoView({ block: 'center' })")  # the facts the capture carried
            tracker.wait_for_timeout(800)
            shot(tracker, "5. Every fact the advert gave, saved with it", 2400)
            ctx.close()
        size = build_gif(frames, out)
        print(f"{out.name}  {size} bytes, {len(frames)} frames; aborted off-machine requests: {len(aborted)}")
        for url in aborted:
            print("  aborted:", url)
        return 0
    finally:
        fixtures.shutdown()
        shutil.rmtree(profile, ignore_errors=True)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("scenario", choices=["fill", "track"])
    ap.add_argument("--out", type=Path)
    ap.add_argument("--extension", type=Path, default=EXTENSION)
    ap.add_argument("--api", default="http://127.0.0.1:8100")
    ap.add_argument("--app", default="http://127.0.0.1:5183")
    ap.add_argument("--token-env", default="YN_DEMO_TOKEN")
    ap.add_argument("--session-env", default="YN_DEMO_SESSION")
    ap.add_argument("--csrf-env", default="YN_DEMO_CSRF")
    a = ap.parse_args()
    if a.scenario == "fill":
        return record_fill(a.out or OUT / "fill.gif", a.extension)
    return record_track(a.api, a.app, a.token_env, a.session_env, a.csrf_env, a.out or OUT / "track.gif", a.extension)


if __name__ == "__main__":
    sys.exit(main())

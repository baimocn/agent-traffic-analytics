"""End-to-end SPA navigation & session replay test for GitHub Issue #17.

Drives real headless Chromium via Playwright (spa_replay.mjs) against a real local AgentCake HTTP server
(agentcake.server.make_listeners), the built page script (agentcake/static/cake.js), and the built local dashboard
(web/dist):
  1. Loads a minimal local SPA on 127.0.0.1:0, performs the exact Issue #17 SPA sequence within one transport.js batch
     window (/ -> pushState /pricing + click -> pushState /signup + click -> replaceState /checkout + click ->
     history.back() to /pricing), and flushes on exit.
  2. Confirms /checkout never appears in batches.url (proving rapid SPA transitions shared a batch), then queries all 5
     real HTTP API endpoints (/api/overview, /api/web, /api/funnel, /api/sessions?path=/checkout, /api/session/<id>)
     and verifies exact page counts, funnel steps, and per-route click attribution.
  3. Opens #/sessions/<id> in Chromium, waits for [data-replay="ready"], asserts the header shows "5 pages", clicks
     each of the 5 [data-pages] [data-page-row] rows, verifies [data-address] updates to each route, and asserts zero
     console or uncaught page errors.
  4. Also verifies a silent SPA pushState (no DOM mutation, no user input) is captured on timer flush.

Skipped, saying what is missing, without node, playwright-core, Chromium (harness.py) or web/dist/index.html.
"""
import http.server
import json
import os
import socket
import sqlite3
import subprocess
import threading
import time
import unittest
import urllib.parse
import urllib.request

from . import collector, harness
import cake_home  # noqa: E402  (tests/ is on the path when the suite runs)
from agentcake import config, register, server, store  # noqa: E402
from agentcake.api import periods  # noqa: E402

DRIVER = os.path.join(harness.HERE, "spa_replay.mjs")
PAGES = os.path.join(harness.ROOT, "web", "dist")
SETTINGS = ("CAKE_PORT", "CAKE_WEB_DIR")  # and CAKE_HOME, which cake_home.scratch() puts back
LOOPBACK = "127.0.0.1"
SITE_KEY = "ck_spa_replay"
SPA_ROUTES = ("/", "/pricing", "/signup", "/checkout")
EXPECTED_PATHS = ["/", "/pricing", "/signup", "/checkout", "/pricing"]
REGISTRATION_BODY = json.dumps(
    {"email": "owner@example.com", "product_updates": False, "consent_version": "2026-11-01"},
    indent=2,
)
BATCH_WAIT_S = 10.0
POLL_S = 0.05

SPA_HTML = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Issue 17 SPA</title>
  <script src="{cake_base}/cake.js" data-site="{site_key}" defer></script>
</head>
<body>
  <main id="app">
    <h1 id="route-title">Home</h1>
    <button id="act-btn" type="button" style="display:block;width:200px;height:40px">Explore</button>
  </main>
  <script>
    const ROUTES = {{
      '/': {{ title: 'Home', cta: 'Explore' }},
      '/pricing': {{ title: 'Pricing', cta: 'Choose plan' }},
      '/signup': {{ title: 'Signup', cta: 'Create account' }},
      '/checkout': {{ title: 'Checkout', cta: 'Pay now' }},
    }}
    function render() {{
      const route = ROUTES[location.pathname] || ROUTES['/']
      document.getElementById('route-title').textContent = route.title
      document.getElementById('act-btn').textContent = route.cta
    }}
    window.__go = function (path, mode) {{
      if (mode === 'replace') history.replaceState({{}}, '', path)
      else history.pushState({{}}, '', path)
      render()
    }}
    window.addEventListener('popstate', render)
    render()
  </script>
</body>
</html>
"""


def free_port():
    with socket.socket() as sock:
        sock.bind((LOOPBACK, 0))
        return sock.getsockname()[1]


def restore(saved):
    for name, value in saved.items():
        if value is None:
            os.environ.pop(name, None)
        else:
            os.environ[name] = value


class SpaServer:
    """Minimal local SPA HTTP server on 127.0.0.1:0 serving the test SPA routes."""

    def __init__(self, cake_base, site_key):
        body = SPA_HTML.format(cake_base=cake_base, site_key=site_key).encode("utf-8")

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                path = urllib.parse.urlsplit(self.path).path
                if path == "/favicon.ico":
                    self.send_response(204)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                if path in SPA_ROUTES:
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=utf-8")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return
                self.send_response(404)
                self.send_header("Content-Length", "0")
                self.end_headers()

        self.server = collector.site_server.Server((LOOPBACK, 0), Handler)
        self.server.daemon_threads = True
        self.host = f"{LOOPBACK}:{self.server.server_port}"
        self.url = f"http://{self.host}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class SpaReplayEndToEnd(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        lacking = harness.missing() + (
            [] if os.path.isfile(os.path.join(PAGES, "index.html"))
            else ["the built local pages (cd web && npm run build)"]
        )
        if lacking:
            raise unittest.SkipTest("SPA replay browser tests need " + "; ".join(lacking))

    def setUp(self):
        self.addCleanup(restore, {name: os.environ.get(name) for name in SETTINGS})
        self.home = cake_home.scratch(self.addCleanup, prefix="cake-spa-test-")
        os.environ.update(CAKE_PORT=str(free_port()), CAKE_WEB_DIR=PAGES)
        config.save_user(site_key=SITE_KEY, disk_min_free_mb=0, lists_auto_update=False)
        con = store.db()
        try:
            register.keep(con, REGISTRATION_BODY, periods.now_ms())
        finally:
            con.close()
        local, _ = server.make_listeners(config.load_cfg())
        threading.Thread(target=local.serve_forever, daemon=True).start()
        self.addCleanup(local.server_close)
        self.addCleanup(local.shutdown)
        self.cake_base = config.base_url()
        self.site = SpaServer(self.cake_base, SITE_KEY)
        self.addCleanup(self.site.close)

    def run_driver(self, *args):
        out = subprocess.run(
            ["node", DRIVER, *args],
            check=True,
            capture_output=True,
            text=True, encoding="utf-8",
            timeout=harness.DRIVE_TIMEOUT_S,
            env=dict(os.environ, CAKE_PLAYWRIGHT=harness.playwright_dir()),
        )
        return json.loads(out.stdout.strip().splitlines()[-1])

    def wait_for_exit_batch(self, session_id):
        deadline = time.monotonic() + BATCH_WAIT_S
        db_path = os.path.join(self.home, "cake.db")
        while time.monotonic() < deadline:
            con = sqlite3.connect(db_path)
            try:
                rows = con.execute(
                    "SELECT seq, why, url, n_env, n_raw FROM batches WHERE session_id=? ORDER BY seq",
                    (session_id,),
                ).fetchall()
            finally:
                con.close()
            if any(why == "exit" for _, why, _, _, _ in rows):
                return rows
            time.sleep(POLL_S)
        raise AssertionError(f"exit batch for session {session_id} did not arrive within {BATCH_WAIT_S}s")

    def api_get(self, path):
        with urllib.request.urlopen(f"{self.cake_base}{path}", timeout=10) as response:
            self.assertEqual(response.status, 200)
            return json.loads(response.read().decode("utf-8"))

    def test_spa_journey_apis_and_replay_ui(self):
        visit = self.run_driver("--mode", "visit", "--site", self.site.url, "--cake", self.cake_base)
        self.assertEqual(visit["consoleErrors"], [])
        self.assertEqual(visit["pageErrors"], [])
        self.assertTrue(visit["sessionId"], "cake.js must store a tab session id")

        batch_rows = self.wait_for_exit_batch(visit["sessionId"])
        batch_paths = [urllib.parse.urlsplit(url or "").path for _, _, url, _, _ in batch_rows]
        self.assertNotIn("/checkout", batch_paths, f"/checkout must not appear in batches.url: {batch_rows}")
        self.assertNotIn("/signup", batch_paths, f"/signup must not appear in batches.url: {batch_rows}")

        overview = self.api_get("/api/overview?range=all")
        self.assertEqual(overview["page_views"]["all"], 5)
        self.assertEqual(overview["pages_per_session"]["all"], 5.0)

        web = self.api_get("/api/web?range=all")
        checkout_row = next((row for row in web["paths"] if row["path"] == "/checkout"), None)
        self.assertIsNotNone(checkout_row, f"/checkout missing from /api/web paths: {web['paths']}")
        self.assertEqual(checkout_row["agent"] + checkout_row["human"], 1)
        self.assertEqual(checkout_row["page_views"], 1)

        funnel = self.api_get("/api/funnel?range=all&step=/&step=/pricing&step=/signup&step=/checkout")
        self.assertEqual([step["path"] for step in funnel["steps"]], ["/", "/pricing", "/signup", "/checkout"])
        self.assertEqual([step["human"] + step["agent"] for step in funnel["steps"]], [1, 1, 1, 1])

        listed = self.api_get("/api/sessions?range=all&path=/checkout")
        self.assertEqual(listed["total"], 1)
        self.assertEqual(len(listed["results"]), 1)
        self.assertEqual(listed["results"][0]["pages"], 5)
        session_id = listed["results"][0]["id"]

        detail = self.api_get(f"/api/session/{urllib.parse.quote(session_id, safe='')}")
        self.assertEqual(detail["session"]["pages"], 5)
        self.assertEqual([page["path"] for page in detail["pages"]], EXPECTED_PATHS)
        self.assertEqual([page["actions"] for page in detail["pages"]], [0, 1, 1, 1, 0])
        clicks = [action for action in detail["actions"] if not action["what"].startswith("Open ")]
        self.assertEqual(
            [(action["what"], action["page"]) for action in clicks],
            [("Click #act-btn", "/pricing"), ("Click #act-btn", "/signup"), ("Click #act-btn", "/checkout")],
        )

        replay_url = f"{self.cake_base}/#/sessions/{urllib.parse.quote(session_id, safe='')}"
        replay = self.run_driver("--mode", "replay", "--url", replay_url)
        self.assertEqual(replay["consoleErrors"], [])
        self.assertEqual(replay["pageErrors"], [])
        self.assertIn("5 pages", replay["header"])
        self.assertEqual(replay["rowCount"], 5)
        self.assertEqual(replay["addresses"], [f"{self.site.host}{path}" for path in EXPECTED_PATHS])

    def test_silent_spa_route_change_captured_on_timer_flush(self):
        silent = self.run_driver("--mode", "silent", "--site", self.site.url, "--cake", self.cake_base)
        self.assertEqual(silent["consoleErrors"], [])
        self.assertEqual(silent["pageErrors"], [])
        self.assertEqual(silent["silentBatch"]["why"], "timer")
        self.assertTrue((silent["silentBatch"]["u"] or "").endswith("/pricing"))
        self.assertEqual(silent["silentBatch"]["paths"], ["/pricing"])

        self.wait_for_exit_batch(silent["sessionId"])

        overview = self.api_get("/api/overview?range=all")
        self.assertEqual(overview["page_views"]["all"], 2)
        self.assertEqual(overview["pages_per_session"]["all"], 2.0)

        listed = self.api_get("/api/sessions?range=all&path=/pricing")
        self.assertEqual(listed["total"], 1)
        self.assertEqual(listed["results"][0]["pages"], 2)
        session_id = listed["results"][0]["id"]

        detail = self.api_get(f"/api/session/{urllib.parse.quote(session_id, safe='')}")
        self.assertEqual(detail["session"]["pages"], 2)
        self.assertEqual([page["path"] for page in detail["pages"]], ["/", "/pricing"])
        self.assertEqual([page["actions"] for page in detail["pages"]], [0, 0])


if __name__ == "__main__":
    unittest.main()

"""The dashboard at a web address shows at once whatever happens to its fonts, its charts' labels whole, and says so
when its server or its own files take long; and dashboard_matrix.py, which checks that in every browser, says so when a
page stays blank or a row does not run.

Up to 0.6.7 the pages waited, with no time limit, for every font face the browser's page held. On some iPhones Safari's
held about 20 that are not AgentCake's, named "Inter" and "Inter var", whose loading never ended: the dashboard stayed
blank. They waited in the same way for a server that takes a request and never answers. Here this checkout's pages go
through every scenario of matrix_scenarios.mjs in one browser, Chromium at a desktop's size; the browsers job of
.github/workflows/tests.yml runs the same in every browser on Linux, macOS and Windows. The parts are in web/tests:
fonts.test.mjs (the preloads, what the page's own fonts are asked for, the charts' labels), slow*.test.mjs (every
request), not-drawn.test.mjs (a page whose files don't come or fail) and index-files.test.mjs (how it asks for them).

What opens a browser is skipped, saying what is missing, without node, playwright-core, a Chromium that starts
(harness.py) or the built pages (cd web && npm run build). CAKE_EVIDENCE_DIR keeps the rows and the screenshots.
"""
import contextlib
import http.server
import io
import json
import os
import shutil
import threading
import unittest
from unittest import mock

from . import dashboard_matrix, harness

CHECKOUT = os.path.join(harness.ROOT, "agentcake", "__main__.py")
PAGES = os.path.join(harness.ROOT, "web", "dist", "index.html")
SCENARIOS = ["in-time", "foreign-never", "foreign-20-never", "foreign-other-letters", "own-5s", "own-30s",
             "foreign-never-own-5s", "own-never", "own-404", "own-blocked", "own-csp", "no-web-fonts", "offline",
             "no-answer", "slow-answer", "silent-files", "silent-styles", "styles-3s", "no-files", "no-styles"]
DESKTOP_CHROMIUM = {"browsers": "chromium", "devices": "desktop"}
WAIT_MS = 3000  # how long a page that stays blank is watched
# What the dashboard's first page did up to 0.6.7 (web/src/main.tsx), and nothing else
WAITS_FOR_EVERY_FONT = b"""<!doctype html><title>Stand-in</title><div id="root"></div><script type="module">
await Promise.allSettled([...document.fonts].map((face) => face.load()))
document.getElementById("root").innerHTML = '<label>E-mail <input type="email"></label>'
fetch("/api/login")
</script>"""
# A driver that plans two rows and gives the first; what it does then is each test's
DRIVER = """const planned = [['webkit', 'desktop', 'in-time'], ['webkit', 'desktop', 'offline']]
const say = (value) => console.log(JSON.stringify(value))
const give = ([browser, device, scenario]) => say({ browser, device, scenario, result: 'pass', problems: [] })
say({ planned })
give(planned[0])
"""


class StandIn(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(WAITS_FOR_EVERY_FONT)))
        self.end_headers()
        self.wfile.write(WAITS_FOR_EVERY_FONT)

    def log_message(self, *args):
        pass


class InABrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        lacking = harness.missing() + ([] if os.path.isfile(PAGES) else ["the built pages (cd web && npm run build)"])
        if lacking:
            raise unittest.SkipTest("the dashboard's matrix needs " + "; ".join(lacking))


def run(*arguments):
    """dashboard_matrix.py with these arguments: its exit code, its rows, what it printed."""
    file, said = os.path.join(harness.out_dir("dashboard-matrix"), "rows.json"), io.StringIO()
    with contextlib.redirect_stdout(said):
        code = dashboard_matrix.main([*arguments, "--json", file])
    with open(file, encoding="utf-8") as f:
        return code, json.load(f), said.getvalue()


class ThisCheckout(InABrowser):
    def test_the_dashboard_shows_whatever_happens_to_its_fonts_and_however_long_its_server_takes(self):
        code, rows, said = run("--start", CHECKOUT, "--browsers", "chromium", "--devices", "desktop",
                               "--out", harness.out_dir("dashboard-matrix"))
        self.assertEqual(code, 0, said)
        self.assertEqual([row["scenario"] for row in rows], SCENARIOS)
        self.assertEqual({(row["browser"], row["device"], row["result"]) for row in rows},
                         {("chromium", "desktop", "pass")})


class TheRunner(InABrowser):
    def test_a_page_that_waits_for_every_font_is_reported_as_blank(self):
        with http.server.ThreadingHTTPServer(("127.0.0.1", 0), StandIn) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                in_time, foreign = dashboard_matrix.rows({
                    **DESKTOP_CHROMIUM, "url": dashboard_matrix.ADDRESS, "through": server.server_address[1],
                    "scenarios": "foreign-never", "wait-ms": WAIT_MS})
            finally:
                server.shutdown()  # before its socket closes: the thread would fail on a closed one on Windows
        self.assertIsNotNone(in_time["login_ms"], in_time)  # with no font of somebody else's, it shows
        self.assertEqual((foreign["result"], foreign["login_ms"], foreign["dashboard_ms"]), ("fail", None, None))
        self.assertRegex("\n".join(foreign["problems"]), r"(?m)^login: the page is still blank after \d+ ms$")

    def test_a_browser_that_does_not_start_fails_the_run_and_its_rows_say_not_run(self):
        with mock.patch.dict(os.environ, CAKE_CHROME=os.path.join(harness.out_dir("no-browser"), "none")):
            code, rows, said = run("--url", dashboard_matrix.ADDRESS, "--browsers", "chromium",
                                   "--devices", "desktop", "--scenarios", "offline")
        self.assertEqual((code, [(row["scenario"], row["result"]) for row in rows]),
                         (1, [("in-time", "not run"), ("offline", "not run")]), said)
        self.assertTrue(all(row["problems"] for row in rows), rows)


@unittest.skipUnless(shutil.which("node"), "the matrix's driver needs node")
class ItsDriver(unittest.TestCase):
    def rows_of(self, then, quiet_s=60):
        """The rows of a driver that gives one of its two and then does this."""
        driver = os.path.join(harness.out_dir("driver"), "driver.mjs")
        with open(driver, "w", encoding="utf-8") as f:
            f.write(DRIVER + then)
        with mock.patch.multiple(dashboard_matrix, DRIVER=driver, ROW_S=quiet_s, ROW_WAITS=0, STOP_S=1):
            return dashboard_matrix.rows({"url": dashboard_matrix.ADDRESS})

    def test_the_rows_a_run_ended_before_say_not_run(self):
        first, second = self.rows_of("process.exit(3)")
        self.assertEqual((first["result"], second["result"]), ("pass", "not run"))
        self.assertEqual(second["problems"], ["the run ended before it (exit code 3)"])

    def test_a_driver_that_hangs_is_stopped_even_one_that_does_not_stop_when_it_is_asked_to(self):
        first, second = self.rows_of("process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)", quiet_s=5)
        self.assertEqual((first["result"], second["result"]), ("pass", "not run"))
        self.assertEqual(second["problems"], ["the run ended before it (no row ended within 5 s)"])

    def test_a_run_whose_driver_fails_or_hangs_after_its_rows_or_gives_others_fails(self):
        with self.assertRaisesRegex(RuntimeError, "exit code 3"):
            self.rows_of("give(planned[1]); process.exitCode = 3")
        with self.assertRaisesRegex(RuntimeError, "no row ended within 5 s"):
            self.rows_of("give(planned[1]); process.stdin.on('end', () => process.exit(0)).resume()", quiet_s=5)
        for row in ("planned[0]", "['webkit', 'desktop', 'own-5s']"):
            with self.subTest(row), self.assertRaisesRegex(RuntimeError, "did not plan this row, or gave it twice"):
                self.rows_of(f"give({row}); setInterval(() => {{}}, 1000)")


class ItsFile(unittest.TestCase):
    def test_a_file_that_cannot_be_written_ends_the_run_before_it_begins(self):
        file = os.path.join(harness.out_dir("none"), "no", "rows.json")
        with contextlib.redirect_stderr(io.StringIO()) as said, self.assertRaises(SystemExit):
            dashboard_matrix.main(["--start", CHECKOUT, "--json", file])
        self.assertIn("--json: ", said.getvalue())

    def test_a_run_that_fails_as_a_whole_leaves_no_rows_of_an_earlier_one(self):
        file = os.path.join(harness.out_dir("earlier"), "rows.json")
        with open(file, "w", encoding="utf-8") as f:
            f.write('[{"result": "pass"}]')
        with mock.patch.object(dashboard_matrix, "rows", side_effect=RuntimeError("the driver failed")):
            with self.assertRaises(RuntimeError):
                dashboard_matrix.main(["--url", dashboard_matrix.ADDRESS, "--json", file])
        self.assertEqual(os.path.getsize(file), 0)


if __name__ == "__main__":
    unittest.main()

"""What a website does itself goes on while cake.js is on its pages, in Chromium, WebKit and Firefox: own_site.mjs from
the suite.

Its route changes: a page changes its address with history.pushState every 200 ms, from its load event until cake.js
has sent the end of its start-up and a second more, as a visitor of a single-page app does with each link. In 0.4.0 to
0.6.7 the frame checks used up what WebKit, the engine of Safari and of every browser on an iPhone, allows a page and
its frames together: 100 history writes in 10 seconds. For 10 seconds each pushState of the website's own threw a
SecurityError there, and a Next.js website showed its error page in place of the page the visitor had chosen.
tests/browser/test_frames_logic.py runs the checks on their own.

Its uploads: while AgentCake takes uploads and doesn't answer, the page sends 20,000 bytes of its own in a fetch with
keepalive. In 0.6.7 and before, cake.js could hold 60,000 of the 65,536 bytes that browsers let a page send so that they
outlive it, and they refused the website's for as long as AgentCake didn't answer. Now cake.js holds half at most until
the page is left, in a hidden tab too. In Chromium and Firefox a big snapshot may borrow the rest for a few seconds, once
on a page; in WebKit, which doesn't give a cancelled upload's bytes back, nothing does. What goes without those bytes
arrives all the same when the visitor leaves while it is on its way. An upload that AgentCake took but answered too late
is cancelled and goes again: AgentCake keeps it once (by its page view and number, collect_store.py), and the replay holds
each event once. tests/browser/test_uploads_logic.py runs the sending on its own.

Its Content-Security-Policy: with the example in SERVER.md, the browser blocks nothing of cake.js.

CAKE_SITE_BROWSERS names the browsers (e.g. "chromium,webkit,firefox"), and each must be installed then; without it, all
three run and one that isn't installed is skipped. Skipped, saying what is missing, without node or playwright-core (see
harness.py).
"""
import json
import os
import re
import subprocess
import unittest

from . import harness

WALKS = os.path.join(harness.HERE, "own_site.mjs")
SERVER_MD = os.path.join(harness.HERE, "..", "..", "SERVER.md")
NAMED = os.environ.get("CAKE_SITE_BROWSERS")
BROWSERS = (NAMED or "chromium,webkit,firefox").split(",")
KEEPALIVE_BYTES = 65536  # what the Fetch spec gives a page for uploads that outlive it
OWN_BYTES = 20000
with open(os.path.join(harness.HERE, "..", "..", "agentcake", "data", "cakejs.json"), encoding="utf-8") as settings:
    BORROWED_MS = json.load(settings)["script"]["batch"]["keepalive_borrow_ms"]


class OwnSite(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        lacking = harness.missing()
        if lacking:
            raise unittest.SkipTest("browser tests need " + "; ".join(lacking))
        with open(SERVER_MD, encoding="utf-8") as document:
            (policy,) = re.findall(r"^Content-Security-Policy: (.+)$", document.read(), re.M)
        walk = subprocess.run(["node", WALKS, "--browsers", ",".join(BROWSERS), "--policy", policy], check=False,
                              capture_output=True, text=True, encoding="utf-8", timeout=harness.DRIVE_TIMEOUT_S,
                              env=dict(os.environ, CAKE_PLAYWRIGHT=harness.playwright_dir()))
        if walk.returncode:
            raise AssertionError(f"own_site.mjs exited {walk.returncode}:\n{walk.stdout}{walk.stderr}")
        cls.runs = {(run["walk"], run["browser"]): run for run in map(json.loads, walk.stdout.splitlines())}

    def in_each_browser(self, walk, check):
        for browser in BROWSERS:
            with self.subTest(browser=browser):
                run = self.runs[walk, browser]
                if "missing" in run and not NAMED:
                    self.skipTest(f"{browser} is not installed: {run['missing']}")
                self.assertNotIn("missing", run)
                check(run)

    def test_every_route_change_of_the_page_works(self):
        def check(run):
            self.assertTrue(run["started_up"], "cake.js never reported the end of its start-up")
            self.assertEqual([], run["failed"])
            self.assertGreater(run["changed"], 5)
        self.in_each_browser("routes", check)

    def assert_goes_through(self, own, at_once):
        self.assertTrue(own["taken"], f"the browser refused it for {own['after_ms']} ms: cake.js held {own['held']}")
        self.assertEqual(OWN_BYTES, own["arrived"])
        self.assertLessEqual(own["held"], KEEPALIVE_BYTES // 2)
        if at_once:
            self.assertEqual(0, own["refused"])
        self.assertLess(own["after_ms"], 2 * BORROWED_MS)

    def test_an_upload_of_the_page_goes_through_while_agentcake_does_not_answer(self):
        def check(run):
            self.assertTrue(run["made"], "cake.js made too few uploads to fill what the browser allows")
            self.assert_goes_through(run, at_once=run["browser"] == "webkit")
        self.in_each_browser("uploads", check)

    def test_and_next_to_a_big_snapshot_and_after_the_page_was_hidden(self):
        def check(run):
            self.assertTrue(run["seen"], "the page's snapshot wasn't a big upload")
            self.assert_goes_through(run["open"], at_once=run["browser"] == "webkit")
            self.assert_goes_through(run["hidden"], at_once=True)
        self.in_each_browser("big", check)

    def test_a_big_snapshot_and_the_last_records_arrive_when_the_visitor_leaves_while_it_is_on_its_way(self):
        def check(run):
            self.assertTrue(run["seen"], "the page's snapshot wasn't a big upload")
            for what in ("snapshot", "hidden"):
                self.assertTrue(run[what],
                                f"{what}: {run['taken']} uploads arrived, {run['lost']} ended with their page")
        self.in_each_browser("left", check)

    def test_a_big_snapshot_that_agentcake_took_but_answered_too_late_goes_again_and_is_kept_once(self):
        def check(run):
            self.assertTrue(run["answered"], f"not every upload was answered: {run}")
            borrows = run["browser"] != "webkit"
            self.assertEqual(borrows, run["cancelled"] > 0, run["cancelled"])
            self.assertEqual(1 + borrows, run["snapshot"], "how many times the snapshot arrived")
            self.assertEqual([204], run["statuses"])
            self.assertEqual(run["batches"], run["kept"])
            self.assertEqual(run["recorded"], run["replayed"], "events in the replay")
        self.in_each_browser("late", check)

    def test_the_policy_in_server_md_blocks_nothing_of_cake_js(self):
        def check(run):
            self.assertEqual({"started_up": True, "blocked": []}, run["allowed"])
            self.assertEqual(["script-src-elem /cake.js"], run["refused"]["blocked"])  # without AgentCake in the policy
        self.in_each_browser("policy", check)


if __name__ == "__main__":
    unittest.main()

"""cake.js's frame checks leave a website's own history alone: agentcake/static/src/automation.js run on its own in Node
(tests/browser/frames_logic.mjs, on a page whose history counts writes as each browser engine's does). The same in the
real browsers is tests/browser/test_own_site.py.

The check for a Chrome started without its IPC flooding protection writes 300 history entries in a hidden frame. WebKit,
which every browser on an iPhone runs, counts a page's writes and its frames' together and refuses more than 100 in 10
seconds. In 0.4.0 to 0.6.7 the check used them up there: for 10 seconds the site's own history.pushState threw a
SecurityError, and a link of a single-page app failed. Now only Blink, whose protection it is, gets the writes, and the
engine says which it is, not the user agent; every other browser's record has no ipcFlooding. A script that a Chrome's
driver puts into every frame, to hide that Chrome is driven, may lock Error.prepareStackTrace: the check still runs.

Skipped without node.
"""
import json
import os
import shutil
import subprocess
import unittest

from . import harness

DRIVER = os.path.join(harness.HERE, "frames_logic.mjs")
NOT_BLINK = ["Safari on an iPhone", "Chrome on an iPhone", "Safari on a Mac", "Safari that says it is Chrome",
             "a Safari to come that asks Error.prepareStackTrace", "a Safari to come that writes functions as V8 does",
             "Firefox"]
PROTECTED = 200  # writes a frame has in 10 seconds in Blink, its protection on


class FramesLogic(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not shutil.which("node"):
            raise unittest.SkipTest("needs node")
        out = subprocess.run(["node", DRIVER], check=True, capture_output=True, text=True, encoding="utf-8",
                             timeout=60).stdout
        cls.browsers = json.loads(out)

    def test_the_websites_own_route_change_works_right_after_the_checks(self):
        self.assertEqual({name: "changed" for name in self.browsers},
                         {name: browser["route"] for name, browser in self.browsers.items()})

    def test_a_browser_that_is_not_blink_gets_no_history_write(self):
        for name in NOT_BLINK:
            with self.subTest(browser=name):
                browser = self.browsers[name]
                self.assertEqual(0, browser["writes"])
                # the frame itself is checked in every browser
                self.assertEqual({"ty": "frames", "t": 1, "iframeSharesRealm": False}, browser["record"])

    def test_blink_is_checked_as_before_whatever_it_says_it_is(self):
        with open(os.path.join(harness.ROOT, "agentcake", "data", "cakejs.json"), encoding="utf-8") as f:
            asked = json.load(f)["script"]["env"]["frame_history_writes"]
        for name in sorted(set(self.browsers) - set(NOT_BLINK)):
            with self.subTest(browser=name):
                applied = asked if "without its limit" in name else PROTECTED
                self.assertEqual(asked, self.browsers[name]["writes"])
                self.assertEqual({"applied": applied, "error": None, "all300": applied == asked},
                                 self.browsers[name]["record"]["ipcFlooding"])

    def test_no_frame_stays_on_the_page(self):
        self.assertEqual({name: (1, 0) for name in self.browsers},
                         {name: (browser["frames"], browser["left"]) for name, browser in self.browsers.items()})


if __name__ == "__main__":
    unittest.main()

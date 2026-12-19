""".github/workflows/tests.yml's browsers and android jobs: the dashboard whatever happens to its fonts and however long
its server takes (tests/browser/dashboard_matrix.py). browsers: in Chromium, Firefox and WebKit, at a desktop's size and
as phones show it, on GitHub's Linux, macOS and Windows; it downloads the browsers web/'s locked playwright-core names,
with the system packages they need, and opens websites with AgentCake's page script on them too
(tests/browser/test_own_site.py). android: in Chrome on the Android emulator, on a Linux machine; the phone's image
comes with its Chrome, from Google's Android repository.

Both take the release's Python and Node, install web/'s packages and build the pages as the release does. A run whose
browsers or phone could not be set up fails at that step; the runner itself fails when one row fails or does not run.
The rows are printed as JSON even then, so that the run's log holds the whole table.

Run with the tests' command in CONTRIBUTING.md, "Tests and checks", from the repository root.
"""
import os
import re
import unittest

from release_trees import ROOT, settings
from test_tests_workflow import (AFTER_NODE, BROWSERS_CAKE_HOME, ENCODING_ERRORS, GIT_BRANCH_STEP, LINUX, MACOS,
                                 WINDOWS_TEMP, WORKFLOW, X64, block, keys, minor, read, rules, steps, top_level)

RUNNER = os.path.join(ROOT, "tests", "browser", "dashboard_matrix.py")
DRIVER = os.path.join(ROOT, "tests", "browser", "dashboard_matrix.mjs")
AFTER_BROWSERS = "if: ${{ !cancelled() && steps.browsers.outcome == 'success' }}"
AFTER_PHONE = "if: ${{ !cancelled() && steps.phone.outcome == 'success' }}"
ROWS = "dashboard-matrix.json"
RUN = f"python -I tests/browser/dashboard_matrix.py --start agentcake/__main__.py --json {ROWS}"
OWN_SITE = f"python -I {' '.join(ENCODING_ERRORS)} -m unittest discover -s tests -p test_own_site.py -v"


def engines():
    """The browsers dashboard_matrix.mjs opens, by Playwright's names, from its list of browsers and devices."""
    devices = re.search(r"^const DEVICES = \[(.*?)^const ", read(DRIVER), re.M | re.S).group(1)
    return sorted(set(re.findall(r"\['(\w+)', '", "[" + devices)))


class Job(unittest.TestCase):
    def job(self, name):
        return block(dict(top_level(read(WORKFLOW)))["jobs"], f"  {name}:")

    def after_the_built_pages(self, job):
        """The job's steps after the release's Python, Node and web/ packages and the pages built as it builds them."""
        branch, checkout, python, node, *others = steps(job)
        toolchain = settings()["toolchain"]
        self.assertEqual(branch, GIT_BRANCH_STEP)
        self.assertTrue(checkout[0].startswith("      - uses: actions/checkout@"), checkout)
        self.assertEqual(checkout[1:], ["        with:", "          persist-credentials: false"])
        self.assertTrue(python[0].startswith("      - uses: actions/setup-python@"), python)
        self.assertEqual(python[1:], ["        id: python", "        with:",
                                      f'          python-version: "{minor(toolchain["python"])}"'])
        self.assertTrue(node[0].startswith("      - uses: actions/setup-node@"), node)
        self.assertEqual(node[1:], ["        id: node", "        with:",
                                    f'          node-version: "{toolchain["node"]}"'])
        install, build = (" ".join(command) for command in settings()["web"]["commands"])
        self.assertEqual(others[:2], [
            ["      - name: The local pages' packages", f"        {AFTER_NODE}", "        working-directory: web",
             f"        run: {install}"],
            ["      - name: The local pages, built", f"        {AFTER_NODE}", "        working-directory: web",
             f"        run: {build}"]])
        return others[2:]

    def test_the_browsers_run_on_linux_macos_and_windows_each_reporting_its_own_failures(self):
        job = self.job("browsers")
        self.assertEqual(keys(job, 4), ["name", "runs-on", "timeout-minutes", "strategy", "steps"])
        self.assertEqual(job[1:4], ["    name: ${{ matrix.os }}, the dashboard in every browser",
                                    "    runs-on: ${{ matrix.os }}", "    timeout-minutes: 45"])
        self.assertEqual(block(job, "    strategy:"), ["    strategy:", "      fail-fast: false", "      matrix:",
                                                       f"        os: [{LINUX}, {MACOS}, {X64}]"])

    def test_every_browser_the_runner_opens_is_installed_then_every_row_runs_and_is_printed_then_the_page_script(self):
        self.assertEqual(self.after_the_built_pages(self.job("browsers")), [
            ["      - name: Chromium, Firefox and WebKit", f"        {AFTER_NODE}", "        id: browsers",
             "        working-directory: web",
             f"        run: npx --no-install playwright-core install --with-deps {' '.join(engines())}"],
            ["      - name: The dashboard, in every scenario", f"        {AFTER_BROWSERS}",
             f"        run: {RUN}", "        env:", *WINDOWS_TEMP],
            ["      - name: Its rows", f"        {AFTER_BROWSERS}", f"        run: cat {ROWS}"],
            ["      - name: A website with the page script on it", f"        {AFTER_BROWSERS}",
             f"        run: {OWN_SITE}", "        env:", BROWSERS_CAKE_HOME,
             "          CAKE_SITE_BROWSERS: chromium,webkit,firefox", *WINDOWS_TEMP]])

    def test_android_runs_on_linux(self):
        job = self.job("android")
        self.assertEqual(keys(job, 4), ["name", "runs-on", "timeout-minutes", "steps"])
        self.assertEqual(job[1:4], ["    name: ubuntu-latest, the dashboard in Chrome on Android",
                                    f"    runs-on: {LINUX}", "    timeout-minutes: 45"])

    def test_a_phone_is_started_then_every_row_runs_in_its_chrome_and_is_printed(self):
        """The phone's step ends once Android is up, or fails with what the emulator said. Its image is one with
        Google's apps (google_apis: Chrome is one of them)."""
        phone, *others = self.after_the_built_pages(self.job("android"))
        self.assertEqual(phone[:4], ["      - name: An Android phone", f"        {AFTER_NODE}", "        id: phone",
                                     "        env:"])
        self.assertEqual(phone[4:6], ["          IMAGE: system-images;android-36;google_apis;x86_64",
                                      "          ANDROID_AVD_HOME: ${{ runner.temp }}"])
        self.assertTrue(phone[-1].startswith("          timeout 600 "), phone[-1])
        self.assertIn("sys.boot_completed", phone[-1])
        self.assertTrue(phone[-1].endswith('|| { cat "$RUNNER_TEMP/emulator.txt"; exit 1; }'), phone[-1])
        self.assertEqual(others, [
            ["      - name: The dashboard, in every scenario", f"        {AFTER_PHONE}",
             f"        run: {RUN.replace(' --json', ' --android --json')}"],
            ["      - name: Its rows", f"        {AFTER_PHONE}", f"        run: cat {ROWS}"]])

    def test_the_runner_gives_the_same_command_for_a_checkout(self):
        self.assertIn("python3" + RUN.removeprefix("python").removesuffix(ROWS), read(RUNNER))

    def test_no_other_job_downloads_a_browser_of_playwrights_or_a_phone_but_the_pages_job_its_webkit(self):
        jobs = dict(top_level(read(WORKFLOW)))["jobs"]
        others = [name for name in keys(jobs, 2) if name not in ("browsers", "android")]
        self.assertEqual([(name, line) for name in others for line in rules("\n".join(self.job(name)))
                          if re.search("playwright|sdkmanager", line)],
                         [("pages", "        run: npx --no-install playwright-core install webkit")])


if __name__ == "__main__":
    unittest.main()

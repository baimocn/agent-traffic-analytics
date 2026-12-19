"""INSTALL.md has the site owner confirm the shop's pages on every run, on an installation and on an upgrade alike, and
every way out of the guide that an upgrade takes comes back to it.

    python3 -I -m unittest discover -s tests -p test_install_shop_confirm.py -v      (from the AgentCake folder)

On 12/10 a coding agent upgraded a static site's AgentCake on its server with INSTALL.md. Step 5 sent it to the manual's
Upgrade AgentCake, which sent it to SERVER.md's Upgrading; it followed that to its end and never came back, so it never
set the shop's pages nor reported them. It had also judged "not a shop" from memory and put "skipped" in its plan
without evidence or a question, which step 4 then allowed. The owner's rule (12/10): on a first installation and on an
upgrade alike, the agent says what it found, and the owner confirms it; an upgrade also says what's new.

So: step 1's item 11 looks at the code of the website on every run, in a folder under the working folder too, and reads
the settings only of an AgentCake that already records the website's visits on this computer: `config get` makes a site
key on first use (config.ensure_cfg), and a server's AgentCake is read after approval. Every plan has the Shop pages
row, with its evidence for each of four cases, ending in a question. The real-site runs of 12/10 then showed that a
first installation asked "not a shop, set nothing: please confirm" without saying what the shop's pages are for, which
only an upgrade from before the release that brought Your shop explained. The owner's rule (12/10): on an installation
and on an upgrade alike, the agent's plan first introduces Likely intent in detail, then gives the agent's
recommendation with its evidence, then asks; an upgrade from before that release also says that both are new. The
introduction is README's answer about Likely intent (test_install_shop_pages.py holds the two to each other), in Likely
intent's own names and threshold (agentcake/data/intent.json). Set the shop's pages sets nothing when the owner
confirmed nothing, and step 7 always has the shop pages as a point of its own. Step 5's sentences on an upgrade, on this
computer and on a server (either option), send a new plan when the approved one didn't say it upgrades, and go on with
its plan afterwards. SERVER.md's Upgrading and both manuals' Upgrade AgentCake start by sending an agent to INSTALL.md's
step 1 and end by sending it back to Set the shop's pages and INSTALL.md's steps 6 and 7. AGENTS.md, which the agent
reads first, says the same in one sentence. test_install_shop_pages.py holds what the pages are and how they are set.
"""
import json
import os
import re
import sys
import unittest

TESTS = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.dirname(TESTS), TESTS]
from agentcake import shop_pages  # noqa: E402  (needs the path above)
from cake_server import ROOT, read  # noqa: E402
from manual_docs import MANUAL_EN, MANUAL_ZH, SERVER_MD, paragraphs  # noqa: E402
from test_install_docs import AGENTS_MD, CHANGELOG_MD, INSTALL_MD, NEW_IN, part, section  # noqa: E402
from test_install_ops import table  # noqa: E402
from test_install_shop_pages import SET_PART, flat, settings_names, step  # noqa: E402

INTENT_JSON = os.path.join(ROOT, "agentcake", "data", "intent.json")
ANCHOR = "#set-the-shops-pages"  # GitHub's anchor of `### Set the shop's pages`
YOUR_SHOP_NEW = "- **Your shop**, a new card in Settings"  # the release notes' line that brought Your shop
# The numbered list of what a plan says about the shop's pages, by each item's bold title, in the owner's order (12/10).
INTRODUCTION, RECOMMENDATION, QUESTION = "Likely intent", "Your recommendation", "The question"
# GitHub's anchors of `## Step 1. ...`, `## Step 6. Check` and `## Step 7. Finish the setup`.
STEP_1, STEP_6, STEP_7 = "#step-1-review-the-website-and-this-computer", "#step-6-check", "#step-7-finish-the-setup"
# Each document that an upgrade leaves INSTALL.md for, the section that upgrades, and the path to INSTALL.md from it.
UPGRADES = {SERVER_MD: ("Upgrading", "INSTALL.md"), MANUAL_EN: ("Upgrade AgentCake", "../INSTALL.md"),
            MANUAL_ZH: ("升级 AgentCake", "../../../INSTALL.md")}
# How each one's first paragraph sends a coding agent to INSTALL.md's step 1, and how its last one sends it back.
FIRST = {SERVER_MD: "A coding agent upgrades AgentCake as [`INSTALL.md`](INSTALL.md) says, from its [step 1]({0}{1}): "
                    "it changes nothing here before you approve its plan.",
         MANUAL_EN: "A coding agent upgrades AgentCake as [`INSTALL.md`](../INSTALL.md) says, from its "
                    "[step 1]({0}{1}): it changes nothing here before you approve its plan.",
         MANUAL_ZH: "编程智能体要按照 [`INSTALL.md`](../../../INSTALL.md)（英文）从[第 1 步]({0}{1})开始升级 AgentCake：你批准"
                    "它的方案之前，它在这里什么都不改。"}
BACK = {SERVER_MD: ("A coding agent that upgrades AgentCake as [`INSTALL.md`](INSTALL.md) says isn't done here: it "
                    "goes back to INSTALL.md for [Set the shop's pages]({0}{1}), and then for its [step 6]({0}{2}) and "
                    "[step 7]({0}{3})."),
        MANUAL_EN: ("A coding agent that upgrades AgentCake as [`INSTALL.md`](../INSTALL.md) says isn't done here: it "
                    "goes back to INSTALL.md for [Set the shop's pages]({0}{1}), and then for its [step 6]({0}{2}) and "
                    "[step 7]({0}{3})."),
        MANUAL_ZH: ("按照 [`INSTALL.md`](../../../INSTALL.md)（英文）升级 AgentCake 的编程智能体，到这里还没有做完：它要回到 "
                    "INSTALL.md，做 [Set the shop's pages]({0}{1})，然后做 INSTALL.md 的[第 6 步]({0}{2})和"
                    "[第 7 步]({0}{3})。")}


def release_that_brought_your_shop():
    """The version whose release notes introduce Your shop, as CHANGELOG.md's heading names it."""
    changelog = read(CHANGELOG_MD)
    heading = re.findall(r"^## (\d+\.\d+\.\d+)\b", changelog[:changelog.index(YOUR_SHOP_NEW)], re.M)
    return heading[-1]


def plan_order(markdown):
    """Step 4's numbered list of what a plan says about the shop's pages, in its order: [(bold title, raw text)]."""
    found = re.search(r"^Every plan has the Shop pages row.*?\n\n((?:(?:\d+\. |   )[^\n]*\n|\n)+)",
                      step(markdown, 4), re.M | re.S)
    if not found:
        raise AssertionError("no numbered list after 'Every plan has the Shop pages row' in step 4")
    items = [item for item in re.split(r"^(?=\d+\. )", found.group(1), flags=re.M) if item.strip()]
    titled = [(re.match(r"\d+\. \*\*([^*]+)\*\*", item), item) for item in items]
    for title, item in titled:
        if not title:
            raise AssertionError(f"an item of step 4's list for the Shop pages row has no bold title: {item[:60]!r}")
    return [(title.group(1), item) for title, item in titled]


def plan_item(markdown, title):
    """The raw text of one item of that list, by its bold title."""
    found = [text for name, text in plan_order(markdown) if name == title]
    if len(found) != 1:
        raise AssertionError(f"no one item '{title}' in step 4's list for the Shop pages row")
    return found[0]


def sub_bullets(item):
    """The bullets nested in one numbered item, each flat."""
    return [flat(bullet) for bullet in re.findall(r"^   - (.*?)(?=^   - |^\S|\n\n|\Z)", item, re.M | re.S)]


def plan_row_cases(markdown):
    """The bullets that say what the Shop pages row recommends in each case, each one flat."""
    return sub_bullets(plan_item(markdown, RECOMMENDATION))


def top_level_points(markdown):
    """Step 7's numbered points, each flat, its indented lines included."""
    return [flat(point) for point in re.findall(r"^\d+\. (.*?)(?=^\d+\. |\Z)", step(markdown, 7), re.M | re.S)]


class EveryRunConfirms(unittest.TestCase):
    """The shop's pages are found from the code, shown with evidence and confirmed on every run."""

    @classmethod
    def setUpClass(cls):
        cls.install = read(INSTALL_MD)
        cls.names, cls.card = settings_names()
        with open(INTENT_JSON, encoding="utf-8") as f:
            cls.intent = json.load(f)

    def test_step_1_looks_at_the_code_on_every_run_an_upgrade_included(self):
        found = flat(step(self.install, 1))
        self.assertIn("Do this on every run of this guide: on an installation, on an upgrade, and when AgentCake is "
                      "this guide's version already.", found)
        self.assertIn("Decide from the code of the website that you connect, in this folder or in a folder under it, "
                      "not from what you remember of the website: list its pages or routes", found)
        self.assertIn("With no code of the website in this folder or under it, such as for a site builder like "
                      "Shopify, there's nothing to list: note where you looked.", found)
        self.assertNotIn("Skip this", found)

    def test_step_1_reads_the_settings_only_of_an_agentcake_that_records_the_visits_here(self):
        """`config get` makes a site key on an AgentCake that has none (config.ensure_cfg), which step 1 doesn't do;
        a server's AgentCake is reached only after approval."""
        keys = list(shop_pages.SETTINGS.values())
        found = flat(step(self.install, 1))
        self.assertIn("If you know AgentCake's command, from item 1 or from step 5, and that AgentCake records the "
                      "website's visits on this computer, also run the command with `config get`, and note its "
                      f"values of `{'`, `'.join(keys[:-1])}` and `{keys[-1]}`. On a server, [{SET_PART}]({ANCHOR}) "
                      "reads them once your plan is approved.", found)
        self.assertNotIn("which changes nothing", found)

    def test_every_plan_has_the_row_even_with_nothing_to_set(self):
        self.assertIn("Every plan has the Shop pages row, on an installation and on an upgrade alike, even when "
                      "nothing is to be set.", flat(step(self.install, 4)))
        self.assertIn("**Your recommendation**, in the Shop pages row: what item 11 of step 1 found, with its "
                      "evidence.", flat(plan_item(self.install, RECOMMENDATION)))
        cases = plan_row_cases(self.install)
        self.assertEqual([case.split(":")[0] for case in cases],
                         ["For a shop", "For a website that isn't a shop",
                          "With no code of the website in this folder or under it",
                          "For shop pages that AgentCake has already, as `config get` showed them"])
        shop, not_a_shop, no_code, set_before = cases
        self.assertIn("Give its parts and the file they came from.", shop)
        self.assertIn("the pages that you listed in its code", not_a_shop)
        for case in (not_a_shop, no_code):
            self.assertTrue(case.endswith("and that you set nothing."), case)
        self.assertIn("that AgentCake uses the common addresses of shops' pages, such as `/cart`,", no_code)
        # A site that isn't a shop still gets them, and a contact form's thank-you page is an order page by them.
        guesses = self.intent["guesses"]
        self.assertTrue("/cart" in guesses["cart"] and "/thank-you" in guesses["order"])
        self.assertIn("that AgentCake still counts a page whose path contains a common address of shops' pages, such "
                      "as `/cart` or `/thank-you`, as that kind of page,", not_a_shop)
        self.assertIn(": where you looked,", no_code)
        # Set the shop's pages leaves all four as they are when one of them has a value, so a confirmed kind that the
        # code shows is not set then: the row says so, and where the site owner changes them.
        self.assertIn("leave all four as they are.", flat(part(self.install, SET_PART)))
        self.assertIn("their values, which stay as they are, all four, whatever the code shows. Put the pages that the "
                      f"code shows next to them: the site owner can change them in Settings, under {self.card}.",
                      set_before)

    def test_the_plan_introduces_likely_intent_then_recommends_then_asks(self):
        """The owner's order (12/10): what the shop's pages are for comes first, then the agent's own recommendation
        with its evidence, then the question. The row gets a short table of its own after a plan's other topics, so
        the introduction sits next to it, not ahead of the whole plan; the example topics table ends with it too."""
        self.assertIn("The site owner can confirm the shop's pages only once they know what the pages are for, so your "
                      "plan says it in this order:", flat(step(self.install, 4)))
        self.assertEqual([title for title, _ in plan_order(self.install)], [INTRODUCTION, RECOMMENDATION, QUESTION])
        self.assertEqual([int(text.split(".")[0]) for _, text in plan_order(self.install)], [1, 2, 3])
        introduction = flat(plan_item(self.install, INTRODUCTION))
        self.assertIn("**Likely intent**, which the shop's pages are for. Introduce it in a part of its own, just "
                      "before the Shop pages row. Give that row a short table of its own, after your plan's other "
                      "topics.", introduction)
        self.assertEqual(table(step(self.install, 4), ("Topic", "Example"))[-1][0], "Shop pages")
        self.assertIn("**Your recommendation**, in the Shop pages row:", flat(plan_item(self.install, RECOMMENDATION)))
        self.assertIn("**The question**, which ends the row:", flat(plan_item(self.install, QUESTION)))

    def test_every_plan_introduces_likely_intent_in_the_owners_language(self):
        """On an installation and on an upgrade alike: only the sentences on what is new depend on the run (a first
        installation of 0.6.5 called Likely intent new in a trial of 12/10)."""
        introduction = flat(plan_item(self.install, INTRODUCTION))
        for words in ("Say what Likely intent is: what a session most likely came to do, which AgentCake works out "
                      "from the pages the session opened and the actions it took, with the reasons on the session's "
                      "page.",
                      "Say that it doesn't change how the session is classified.",
                      "Give its six intents, one bullet each, with all that the answer to",
                      "Keep the names that AgentCake's pages show in English, as they show them: the intents' names, "
                      f"such as {self.intent['names']['shopping']}, and other names, such as Script bot, Settings and "
                      f"{self.card}. Tell the rest in the site owner's language. For a site owner who writes in "
                      "another language, don't paste the English."):
            self.assertIn(words, introduction)
        sentences = re.split(r"(?<=[.:])\s+", introduction)
        saying_new = [sentence for sentence in sentences if re.search(r"\bnew\b", sentence)]
        self.assertEqual(len(saying_new), 2, saying_new)
        self.assertRegex(saying_new[0], NEW_IN)
        self.assertEqual(saying_new[1], "Otherwise, such as on a first installation, don't call them new.")

    def test_the_introduction_says_which_intents_the_shop_pages_decide(self):
        names, thresholds = self.intent["names"], self.intent["thresholds"]
        self.assertEqual(self.intent["order"][0], "shopping", "the first rule tried")
        self.assertEqual(self.intent["steps"], ["cart", "checkout", "order"])
        self.assertIn("product_pages: different product pages", thresholds["_about"])
        self.assertIn("q", self.intent["search_keys"])
        self.assertIn(f"Then say which of them the shop's pages decide: {names['shopping']}, from the cart, the "
                      f"checkout and the order page, and {names['comparing']}, from {thresholds['product_pages']} or "
                      "more different product pages. A search in a page's address, such as `?q=`, also fits "
                      f"{names['comparing']}, on any website.", flat(plan_item(self.install, INTRODUCTION)))

    def test_the_row_ends_with_a_question(self):
        row = re.search(r"^\| Shop pages \| ([^|]+) \|$", step(self.install, 4), re.M).group(1)
        self.assertTrue(row.endswith("?"), row)
        self.assertIn("**The question**, which ends the row: the site owner confirms the pages or corrects them",
                      flat(plan_item(self.install, QUESTION)))

    def test_the_plan_never_skips_the_row(self):
        for sentence in re.split(r"(?<=[.?!])\s+", flat(step(self.install, 4))):
            if re.search(r"(?i)\bshop", sentence):
                self.assertNotRegex(sentence, r"(?i)\b(?:skip|omit)\w*|\bleav\w*\b[^.]*\bout\b")

    def test_only_an_upgrade_from_before_your_shop_hears_that_it_is_new(self):
        version = release_that_brought_your_shop()
        self.assertEqual(NEW_IN.findall(flat(self.install)), [version], "the one other release INSTALL.md names")
        self.assertIn(f"On an upgrade from a version before {version}, this part starts by saying that Likely intent "
                      f"and {self.card}, the card in Settings that names the shop's pages, are new in {version}. "
                      "Otherwise, such as on a first installation, don't call them new.",
                      flat(plan_item(self.install, INTRODUCTION)))

    def test_nothing_confirmed_means_nothing_set(self):
        text = flat(part(self.install, SET_PART))
        nothing = ("If the site owner confirmed in your approved plan that nothing is to be set, such as for a website "
                   "that isn't a shop, set nothing, and say so in step 7.")
        self.assertIn(nothing, text)
        self.assertLess(text.index(nothing), text.index("agentcake config set"))
        self.assertIn("Otherwise, set the shop's pages that the site owner confirmed", text)

    def test_step_7_has_the_shop_pages_as_a_point_of_its_own_every_time(self):
        points = [point for point in top_level_points(self.install) if point.startswith("**Shop pages**:")]
        self.assertEqual(len(points), 1, "one point of its own")
        self.assertIn("or that you set none and why, as the site owner confirmed in your plan. Include this point "
                      "even when nothing changed.", points[0])
        self.assertIn(f"Settings, under {self.card}", points[0])


class UpgradesComeBack(unittest.TestCase):
    """Every way out of INSTALL.md that an upgrade takes sends the agent back to Set the shop's pages, then steps 6
    and 7."""

    @classmethod
    def setUpClass(cls):
        cls.install = read(INSTALL_MD)

    def test_the_headings_they_point_at_exist(self):
        self.assertIn(f"\n### {SET_PART}\n", self.install)
        self.assertEqual(re.sub(r"[^a-z0-9 -]", "", SET_PART.lower()).replace(" ", "-"), ANCHOR[1:])
        for anchor in (STEP_1, STEP_6, STEP_7):
            heading, = re.findall(r"^## (Step \d\. .*)$", self.install, re.M)[int(anchor[6]) - 1:int(anchor[6])]
            self.assertEqual("#" + re.sub(r"[^a-z0-9 -]", "", heading.lower()).replace(" ", "-"), anchor)

    def test_step_5s_upgrade_comes_back_to_the_guide(self):
        paragraph, = [text for text in paragraphs(step(self.install, 5)) if "upgrade it instead" in text]
        self.assertIn("An upgrade follows this guide too: item 11 of step 1 and your plan's Shop pages row come before "
                      "it. If your approved plan doesn't say that it upgrades AgentCake, send the site owner a new "
                      "plan that does, with the Likely intent part that step 4 gives an upgrade, and wait for their "
                      "approval. Once the upgrade is done, on this computer or on "
                      f"the server, come back here and go on with your plan, [{SET_PART}]({ANCHOR}) included, and then "
                      "with steps 6 and 7.", paragraph)
        self.assertLess(paragraph.index("upgrade it instead"), paragraph.index("An upgrade follows this guide too"))

    def test_a_server_that_runs_an_older_agentcake_upgrades_and_comes_back(self):
        """Step 5's paragraph above is about this computer. Set up the server says it for a server, before the path
        option leaves for SERVER.md's own steps, so that both options read it: a plan that says so, SERVER.md's
        Upgrading, and back to the rest of its plan."""
        server = flat(part(self.install, "Set up the server"))
        paragraph = ("If the server already runs an AgentCake from before this guide's version, upgrade it, with "
                     "either option, only with a plan that says so: if your approved plan doesn't, send the site "
                     "owner a new plan that does, with the Likely intent part that step 4 gives an upgrade, and wait "
                     "for their approval. Then upgrade it as [Upgrading](SERVER.md#upgrading) says for the way it "
                     f"runs, come back here, and go on with your plan, [{SET_PART}]({ANCHOR}) included, and then with "
                     "steps 6 and 7.")
        self.assertIn(paragraph, server)
        self.assertLess(server.index(paragraph), server.index("For the path option, follow the server steps in"))

    def test_each_upgrade_section_starts_at_install_md_and_ends_by_sending_the_agent_back(self):
        """CHANGELOG.md and the release notes send a server's upgrade straight to SERVER.md's Upgrading, and an agent
        that read INSTALL.md follows the section to its end."""
        for path, (heading, install) in UPGRADES.items():
            with self.subTest(document=os.path.relpath(path, ROOT)):
                found = paragraphs(section(read(path), heading))
                self.assertEqual(flat(found[0]), FIRST[path].format(install, STEP_1))
                self.assertEqual(flat(found[-1]), BACK[path].format(install, ANCHOR, STEP_6, STEP_7))

    def test_agents_md_says_it_in_one_sentence(self):
        self.assertIn("On an install and on an upgrade alike, your plan shows the shop's pages for the user to "
                      "confirm, and your last message names the ones that you set, or why you set none.",
                      flat(read(AGENTS_MD)))


if __name__ == "__main__":
    unittest.main()

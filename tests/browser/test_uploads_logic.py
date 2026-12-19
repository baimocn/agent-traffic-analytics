"""cake.js's sending (agentcake/static/src/transport.js and parked.js) and what it leaves the website: the parts alone in
Node (tests/browser/uploads_logic.mjs), with a fetch that answers when told to.

A browser gives all scripts of a page 65,536 bytes for uploads that outlive it (fetch with keepalive,
navigator.sendBeacon) and refuses more. Until the page is left, cake.js's keep to half of them together, so that the
website's own have the other half when AgentCake doesn't answer. What doesn't fit, such as a big page's snapshot, goes
without keepalive, and a copy of it is kept for the tab's next page first. When the page is left before such an upload
is answered, it goes once more, with keepalive: then cake.js uses what it may use at most.

A script may close the whole browser as soon as a page has loaded, and an upload that begins to go as the page is left
then comes too late. So in Chrome's engine and Firefox's, uploads may borrow more than the half from the start, as a
page's first snapshot often must. When one isn't answered within a few seconds, all that borrowed are cancelled, which
gives their bytes back to the page, and go again without keepalive; nothing more borrows on that page. Safari's engine
doesn't give a cancelled upload's bytes back, so nothing borrows there.
tests/browser/test_own_site.py sends in real browsers.

While AgentCake doesn't take uploads (it is stopped, and Caddy answers 502 in its place), a tick of cake.js without new
records sends one of those it keeps, each in its turn, and a tick with new records sends those alone. A new page of the
tab begins the same way. In 0.6.7 and before, each tick sent all of them again.

Skipped without node.
"""
import json
import os
import shutil
import subprocess
import unittest

from . import harness

DRIVER = os.path.join(harness.HERE, "uploads_logic.mjs")
KEEPALIVE_BYTES = 65536  # the Fetch spec, for a page and all its scripts


def held(uploads):
    return sum(upload["size"] for upload in uploads if upload["keepalive"])


def went(uploads):
    return [(upload["seq"], upload["keepalive"], upload["status"]) for upload in uploads]


def how(upload):
    return upload["seq"], upload["keepalive"], upload["zipped"]


class UploadsLogic(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not shutil.which("node"):
            raise unittest.SkipTest("needs node")
        out = subprocess.run(["node", DRIVER], check=True, capture_output=True, text=True, encoding="utf-8",
                             timeout=60).stdout
        payload = json.loads(out)
        cls.batch, cls.cases = payload["batch"], payload["cases"]

    def test_the_limits_are_half_of_what_a_page_has_while_it_is_open_and_almost_all_of_it_as_it_is_left(self):
        self.assertEqual(KEEPALIVE_BYTES // 2, self.batch["keepalive_open_bytes"])
        self.assertLess(self.batch["keepalive_max_bytes"], KEEPALIVE_BYTES)

    def test_uploads_without_an_answer_hold_half_at_most(self):
        case = self.cases["no_answer"]
        self.assertEqual(10, len(case["open"]))
        self.assertLessEqual(held(case["open"]), self.batch["keepalive_open_bytes"])
        self.assertGreater(held(case["open"]), self.batch["keepalive_open_bytes"] // 2)

    def test_what_does_not_fit_is_kept_before_it_goes(self):
        kept = 0
        for upload in self.cases["no_answer"]["open"]:
            kept += not upload["keepalive"]
            self.assertEqual(kept, upload["parked"])
        self.assertGreater(kept, 0)

    def test_as_the_page_is_left_uploads_outlive_it_up_to_the_higher_limit_and_the_others_stay_kept(self):
        case = self.cases["no_answer"]
        self.assertEqual({True}, {upload["keepalive"] for upload in case["exit"]})
        self.assertGreater(held(case["open"] + case["exit"]), self.batch["keepalive_open_bytes"])
        self.assertLessEqual(held(case["open"] + case["exit"]), self.batch["keepalive_max_bytes"])
        # eleven batches: those that went with keepalive while the page was open aren't kept, all others are
        self.assertEqual(11 - sum(upload["keepalive"] for upload in case["open"]), case["parked"])

    def test_a_big_upload_leaves_the_website_its_half_too(self):
        case = self.cases["big_first"]
        self.assertGreater(case["open"][0]["size"], self.batch["keepalive_open_bytes"])
        self.assertEqual([(False, 1), (True, 1)], [(upload["keepalive"], upload["parked"]) for upload in case["open"]])
        self.assertEqual(1, case["parked"])

    def test_with_answers_nothing_stays_kept(self):
        case = self.cases["answered"]
        self.assertEqual([False, True, False, True], [upload["keepalive"] for upload in case["open"]])
        self.assertEqual(0, case["parked"])

    def test_a_page_that_is_only_hidden_still_leaves_the_website_its_half(self):
        case = self.cases["hidden"]
        self.assertEqual([(0, False), (1, True), (2, False)], [(up["seq"], up["keepalive"]) for up in case["there"]])
        self.assertEqual(2, case["parked"])  # each copy kept before it went
        # left after all: one of the two big ones has room, and the last records
        self.assertEqual([(0, True), (3, True)], [(up["seq"], up["keepalive"]) for up in case["left"]])
        self.assertLessEqual(held(case["there"] + case["left"]), self.batch["keepalive_max_bytes"])

    def test_an_answer_makes_room_again(self):
        self.assertEqual([True, True, False, True],
                         [upload["keepalive"] for upload in self.cases["room_again"]["open"]])

    def test_what_would_end_with_the_page_goes_once_more_as_the_page_is_left(self):
        for name in ("left_with_a_big_one", "left_with_one_too_many", "left_before_it_is_cut"):
            with self.subTest(case=name):
                case = self.cases[name]
                self.assertEqual([(0, True), (1, False)], [(up["seq"], up["keepalive"]) for up in case["open"]])
                self.assertEqual([(1, True), (2, True)], [(up["seq"], up["keepalive"]) for up in case["exit"]])
                self.assertEqual(case["open"][1]["size"], case["exit"][0]["size"])
                self.assertEqual([3], [up["seq"] for up in case["again"]])
                self.assertLessEqual(held(case["open"] + case["exit"] + case["again"]),
                                     self.batch["keepalive_max_bytes"])
                self.assertEqual(0, case["parked"])

    def test_big_uploads_borrow_the_websites_half_for_a_few_seconds_at_most(self):
        half, most = self.batch["keepalive_open_bytes"], self.batch["keepalive_max_bytes"]
        for engine in ("Blink", "Gecko"):
            with self.subTest(engine=engine):
                case = self.cases[f"borrows_in_{engine}"]
                self.assertEqual([(0, True, 204), (1, True, "cancelled"), (2, True, "cancelled"), (3, False, None)],
                                 went(case["open"]))
                self.assertTrue(half < held(case["open"]) <= most, held(case["open"]))
                self.assertEqual(1, case["parked"])  # the last one, for which there was no room at all
                # both go again, after a copy was kept, and without keepalive: Firefox gives their bytes back a little later
                self.assertEqual([(1, False, None), (2, False, None)], went(case["again"]))
                self.assertEqual(3, case["kept"])
                self.assertEqual([(4, False, None), (5, False, None)], went(case["after"]))  # and nothing borrows now

    def test_nothing_borrows_in_safari_which_does_not_give_the_bytes_back(self):
        case = self.cases["borrows_in_WebKit"]
        self.assertEqual([(0, True, 204), (1, False, None), (2, True, None), (3, True, None)], went(case["open"]))
        self.assertEqual([], case["again"])

    def test_what_borrowed_and_was_answered_is_not_sent_again_and_the_next_may_borrow(self):
        case = self.cases["borrowed_and_answered"]
        self.assertEqual(([(0, True, 204), (1, True, 204)], 0), (went(case["sent"]), case["parked"]))

    def test_when_cake_cannot_be_reached_one_that_borrowed_goes_again_at_once_and_the_others_wait(self):
        case = self.cases["borrowed_and_failed"]
        self.assertEqual([(0, True, "failed"), (1, True, "failed"), (0, False, None)], went(case["sent"]))
        self.assertEqual(2, case["parked"])

    def test_what_a_hidden_page_sends_may_borrow_too_and_goes_at_once(self):
        case = self.cases["hidden_while_it_borrows"]
        self.assertEqual([(seq, True, False) for seq in range(4)], [how(upload) for upload in case["sent"]])
        self.assertEqual(0, case["parked"])

    def test_but_a_big_batch_of_a_hidden_page_is_zipped_first(self):
        # plain, a slow connection may not carry it in the time for which it may borrow
        made, being_zipped = (self.cases[f"hidden_with_a_big_one_{name}"] for name in ("made", "being_zipped"))
        self.assertEqual(([], 1), (made["at_once"], made["parked"]))
        self.assertEqual([(1, True, False)], [how(upload) for upload in being_zipped["at_once"]])
        self.assertEqual(1, being_zipped["parked"])
        for case in (made, being_zipped):
            self.assertEqual([(0, True, True)], [how(upload) for upload in case["then"]])

    def test_one_that_finds_no_room_to_borrow_goes_without_keepalive_at_once(self):
        case = self.cases["no_room_to_borrow"]
        self.assertEqual([(0, True, "refused"), (0, False, None), (1, False, None)], went(case["sent"]))
        self.assertEqual((2, 0), (case["parked"], case["sent"][-1]["lost"]))

    def test_the_page_is_left_while_an_upload_borrows_or_after_it_was_cancelled(self):
        case = self.cases["left_while_it_borrows"]
        self.assertEqual(([(1, True, None)], 0), (went(case["before"]["exit"]), case["before"]["parked"]))
        self.assertEqual([(0, True, None), (1, True, None)], went(case["after"]["exit"]))

    def test_after_the_visitor_said_no_what_borrowed_does_not_go_again(self):
        self.assertEqual({"sent": 1, "parked": 0}, self.cases["stopped_while_it_borrows"])

    def test_nothing_borrows_on_a_page_that_begins_with_a_copy_of_the_last_one(self):
        self.assertEqual([(0, False, None)], went(self.cases["borrows_on_the_next_page"]["sent"]))

    def test_a_batch_is_counted_as_lost_only_when_it_was_neither_taken_nor_kept(self):
        self.assertEqual({"lost": [0, 0, 1]}, self.cases["nothing_kept"])
        left = {name: [(up["seq"], up["keepalive"], up["lost"]) for up in uploads]
                for name, uploads in self.cases["left_and_nothing_kept"].items()}
        self.assertEqual([(0, True, 0), (1, True, 0)], left["cut"])  # ended by the browser, it still goes
        self.assertEqual([(1, True, 1), (2, True, 1)], left["too_big"])  # the first can't go: it is counted, once

    def test_a_page_does_not_gather_what_fails_for_the_moment_it_is_left(self):
        # the four before the last were given up, and counted, as the next ones came
        self.assertEqual([(4, 4), (5, 4)], [(up["seq"], up["lost"]) for up in self.cases["unreachable"]["exit"]])

    def test_a_batch_that_is_being_zipped_goes_plain_only_if_that_fits(self):
        case = self.cases["while_zipping"]

        def seen(uploads):
            return [how(upload) for upload in uploads]
        self.assertEqual(([(1, True, False)], 1), (seen(case["hidden"]["at_once"]), case["hidden"]["parked"]))
        self.assertEqual([(0, True, True)], seen(case["hidden"]["then"]))  # the page is still there: it goes zipped
        self.assertEqual(([], 1), (seen(case["big"]["at_once"]), case["big"]["parked"]))
        self.assertEqual([(0, True, True)], seen(case["big"]["then"]))
        self.assertEqual([(0, True, False), (1, True, False)], seen(case["left"]))  # nothing can be waited for

    def test_what_was_answered_does_not_go_again_as_the_page_is_left(self):
        case = self.cases["left_after_the_answers"]
        self.assertEqual([2], [upload["seq"] for upload in case["exit"]])
        self.assertEqual(1, case["parked"])  # the one AgentCake didn't take, for the tab's next page

    def test_while_uploads_fail_each_tick_sends_one(self):
        case = self.cases["failing"]
        self.assertEqual([[seq] for seq in range(8)], [tick["seqs"] for tick in case["busy"]])
        self.assertEqual([*range(1, 9)], [tick["parked"] for tick in case["busy"]])
        self.assertEqual([[seq % 8] for seq in range(10)], [tick["seqs"] for tick in case["quiet"]])
        self.assertEqual({8}, {tick["parked"] for tick in case["quiet"]})

    def test_once_one_is_taken_all_that_were_kept_go_again(self):
        case = self.cases["failing"]
        self.assertEqual([[2], [0, 1, 3, 4, 5, 6, 7], []], [tick["seqs"] for tick in case["back"]])
        self.assertEqual(list(range(8)), sorted(case["taken"]))
        self.assertEqual(0, case["back"][-1]["parked"])

    def test_one_that_is_never_taken_does_not_hold_up_the_others(self):
        case = self.cases["one_never_taken"]
        self.assertEqual([1, 2, 3], sorted(case["taken"]))
        self.assertEqual(1, case["quiet"][-1]["parked"])

    def test_a_new_page_of_the_tab_sends_one_until_one_is_taken(self):
        case = self.cases["next_page"]
        self.assertEqual(1, case["idle"])
        self.assertEqual([[1], [2], []], [tick["seqs"] for tick in case["ticks"]])
        # the others go at once then, not at the next tick: this page may be a short one
        self.assertEqual([[], [0, 1, 3, 4, 5], []], [tick["then"] for tick in case["ticks"]])
        self.assertEqual(list(range(6)), sorted(case["taken"]))
        self.assertEqual(0, case["ticks"][-1]["parked"])


if __name__ == "__main__":
    unittest.main()

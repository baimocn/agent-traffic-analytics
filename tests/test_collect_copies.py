"""A batch that is here twice at the same time: collect.py and collect_store.py.

    python3 -I -m unittest discover -s tests -p test_collect_copies.py -v      (from the AgentCake folder)

When AgentCake takes an upload but its answer takes too long, cake.js cancels the upload and sends the same batch again
(static/src/transport.js, cakejs.json keepalive_borrow_ms). AgentCake can't know that the first one was cancelled, so on a
busy server both wait for store.LOCK. One is kept, whichever has the lock first, and the other is answered 204 as a copy.
A copy that comes after the first one was kept is in test_collect.py, and the same in a real browser in
tests/browser/test_own_site.py.
"""
import os
import sys
import threading
import time
import unittest

TESTS = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.dirname(TESTS), TESTS]
from agentcake import store  # noqa: E402
from test_collect import CollectCase, batch  # noqa: E402

WAIT_S = 30


class TwoAtOnce(CollectCase):
    def test_a_batch_and_its_copy_that_wait_for_the_lock_together_are_kept_once(self):
        answers = []
        uploads = [threading.Thread(target=lambda: answers.append(self.post(batch()).status), daemon=True)
                   for _ in range(2)]
        with store.LOCK:
            for upload in uploads:
                upload.start()
            deadline = time.monotonic() + WAIT_S
            while store.LOCK.waiting() < len(uploads) and time.monotonic() < deadline:
                time.sleep(0.01)
            waited = store.LOCK.waiting()
        for upload in uploads:
            upload.join(WAIT_S)
        self.assertEqual((waited, answers), (2, [204, 204]))
        sent = batch()
        self.assertEqual([len(self.stream(stream)) for stream in ("rrweb", "raw", "env")],
                         [len(sent[field]) for field in "erx"])
        self.assertEqual(self.one("SELECT COUNT(*) FROM batches")[0], 1)
        self.assertEqual(self.one("SELECT COUNT(*) FROM requests")[0], 2, "each is a request")


if __name__ == "__main__":
    unittest.main()

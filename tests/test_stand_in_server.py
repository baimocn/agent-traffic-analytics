"""The listener of the stand-ins a test's browser opens (tests/site/site_server.py Server): a browser closed while its
page loads may reset its connections, which is no error of the test's, so the log of the run gets no traceback for it;
any other error still writes one. Without it, a run whose tests all passed had a traceback in its log now and then, and
the release's check of the logs failed.

    python3 -I -m unittest discover -s tests -p test_stand_in_server.py -v      (from the AgentCake folder)
"""
import contextlib
import http.client
import io
import os
import re
import socket
import struct
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler

TESTS = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(TESTS, "site"))
import site_server  # noqa: E402  (needs the path above)

WAIT_S = 10
STAND_INS = ("site/site_server.py", "browser/collector.py", "browser/test_spa_replay.py")


class StandInServer(unittest.TestCase):
    def said(self, handler, sent, go):
        """What the listener's log holds once the connection of a client that sent sent, and then went as go does, has
        ended."""
        begun, ended, log = threading.Event(), threading.Event(), io.StringIO()

        class Ending(site_server.Server):
            def process_request_thread(self, request, client_address):
                begun.set()
                try:
                    super().process_request_thread(request, client_address)
                finally:
                    ended.set()

        with contextlib.redirect_stderr(log), Ending((site_server.LOCAL_HOST, 0), handler) as server:
            threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
            try:
                with socket.create_connection(server.server_address, timeout=WAIT_S) as sock:
                    sock.sendall(sent)
                    self.assertTrue(begun.wait(WAIT_S))
                    go(sock)
                self.assertTrue(ended.wait(WAIT_S))
            finally:
                server.shutdown()
        return log.getvalue()

    def test_a_browser_that_resets_its_connection_leaves_no_line(self):
        def reset(sock):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))  # close() sends a reset
        self.assertEqual("", self.said(BaseHTTPRequestHandler, b"GET / HTTP/1.1\r\n", reset))

    def test_any_other_error_still_writes_its_traceback(self):
        """A fault of the stand-in's own, and an AgentCake that a handler asked and that gave no answer."""
        for error in (RuntimeError("the stand-in's own fault"), ConnectionRefusedError("no AgentCake"),
                      http.client.RemoteDisconnected("an AgentCake that gave no answer")):
            class Failing(BaseHTTPRequestHandler):
                def handle(self):
                    raise error
            with self.subTest(error=type(error).__name__):
                self.assertIn(f"{type(error).__name__}: {error}", self.said(Failing, b"", lambda sock: None))

    def test_every_stand_in_a_browser_opens_has_it(self):
        for name in STAND_INS:
            with open(os.path.join(TESTS, *name.split("/")), encoding="utf-8") as f:
                text = f.read()
            self.assertIsNone(re.search(r"ThreadingHTTPServer\(\(", text), name)
            self.assertRegex(text, r"\bServer\(\(", name)


if __name__ == "__main__":
    unittest.main()

"""A client that goes away, on each of AgentCake's listeners (server.py's two and the dashboard's, dashboard_server.py):
wherever its request was, the log says nothing of it, and the next client is answered. Any other error of a connection
writes one line. No line holds the client's address, which AgentCake never stores (PRIVACY.md). A client that reset its
connection before its request was whole used to write a traceback with its address (socketserver's handle_error): on a
server that faces the internet itself, a visitor's.

    python3 -I -m unittest discover -s tests -p test_server_client_gone.py -v      (from the AgentCake folder)
"""
import contextlib
import io
import itertools
import os
import socket
import socketserver
import struct
import sys
import threading
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cake_home  # noqa: E402
from cake_server import POLL_S, CakeServer, free_port, http  # noqa: E402  (puts the repository first)
from dashboard_harness import HOST, URL  # noqa: E402
from test_server_mode import visit  # noqa: E402
from test_server_slow_clients import GRACE_S, HALF_A_REQUEST, POSTS  # noqa: E402
from agentcake import config, dashboard_server, server  # noqa: E402
from agentcake.config import LOCAL_HOST  # noqa: E402
from agentcake.netfacts import lb_headers  # noqa: E402

# An IPv4 and an IPv6 client as accept() gives them, at documentation addresses (RFC 5737, RFC 3849): a test's own
# clients all come from this computer
CLIENTS = (("203.0.113.7", 51234), ("2001:db8:7::9", 51234, 0, 0))
# Each listener's handler, its class as serve() makes it, and the start of a POST whose body it reads
LISTENERS = tuple((handler, listener_class, post) for (handler, post), listener_class in zip(
    POSTS, (server.Listener, server.PublicListener, dashboard_server.DashboardListener), strict=True))
WHOLE = f"GET / HTTP/1.1\r\nHost: {HOST}\r\n\r\n".encode()
UNREADABLE = b"\x16\x03\x01\r\n\r\n"  # as a port scanner's TLS hello is to a listener that speaks HTTP: no request line
# What a proxy may write for a visitor's address that is none, or is one written another way (the last two), and what
# of it may be in no file and no line of the log (cb00:7107 is 203.0.113.7 as an older ipaddress writes a mapped one)
ODD_ADDRESSES = ("203.0.113.7:51234", "203.0.113.777", "203.0.113.7, 198.51.100.4", "for=203.0.113.7",
                 "[2001:db8:7::9]:443", "2001:db8:7:::9", "2001:db8:7::9%eth0", "::ffff:203.0.113.7")
WRITTEN = ("203.0.113", "198.51.100", "2001:db8", "cb00:7107")


def places(post):
    """Where a client's request may be when the client goes: what it has sent of it, and whether the listener is
    writing its answer by then."""
    return {"before its request": (b"", False), "within its headers": (post, False),
            "within its body": (post + b"Content-Length: 1000\r\n\r\nthe start of it", False),
            "while it is answered": (WHOLE, True),
            "while one that can't be read is refused": (UNREADABLE, True)}


def go(sock):
    """The client goes away: its connection is reset, not closed in order."""
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))  # on, for 0 s: close() sends a reset
    sock.close()


class AClientGone(unittest.TestCase):
    """On each listener, in this process: a client at an address of the internet's."""

    def setUp(self):
        cake_home.scratch(self.addCleanup)
        config.save_user(dashboard_listen=f"{LOCAL_HOST}:{free_port()}", dashboard_url=URL)
        self.log = io.StringIO()
        redirect = contextlib.redirect_stderr(self.log)
        redirect.__enter__()
        self.addCleanup(redirect.__exit__, None, None, None)
        self.began, self.answering, self.gone, self.ended = (threading.Event() for _ in range(4))
        send_response_only = server.LocalHandler.send_response_only

        def once_the_client_is_gone(handler, *status):
            """An answer's first step, before it sends anything. flush_headers would be too late a step to wait in:
            Python 3.11 sends no headers with its answer to a request line it can't read, where 3.14 does."""
            self.answering.set()
            self.gone.wait(GRACE_S)
            send_response_only(handler, *status)

        patch = mock.patch.object(server.LocalHandler, "send_response_only", once_the_client_is_gone)
        patch.start()
        self.addCleanup(patch.stop)

    def listen(self, handler, listener_class, client):
        """The port of a listener whose every connection comes from client, answering in a thread until the test ends;
        began and ended are set as a connection's thread begins and once it has ended, its error handled."""
        began, ended = self.began, self.ended

        class Reached(listener_class):
            def get_request(self):
                connection, _ = super().get_request()
                return connection, client

            def process_request_thread(self, request, client_address):
                began.set()
                try:
                    super().process_request_thread(request, client_address)
                finally:
                    ended.set()

        listener = Reached((LOCAL_HOST, 0), handler)
        self.addCleanup(listener.server_close)
        threading.Thread(target=listener.serve_forever, kwargs={"poll_interval": POLL_S}, daemon=True).start()
        self.addCleanup(listener.shutdown)
        return listener.server_address[1]

    def connect(self, port, sent):
        """A client's connection, sent sent; nothing said and nothing of an earlier one left to see."""
        for event in (self.began, self.answering, self.gone, self.ended):
            event.clear()
        self.log.seek(0)
        self.log.truncate()
        sock = socket.create_connection((LOCAL_HOST, port), timeout=GRACE_S)
        self.addCleanup(sock.close)
        sock.sendall(sent)
        return sock

    def answer(self, port, sent=WHOLE):
        """What a client that stays receives until the listener closes its connection; b"" for a reset, as a connection
        closed with its request unread gives."""
        sock = self.connect(port, sent)
        self.gone.set()  # its answer waits for no one
        with sock.makefile("rb") as received, contextlib.suppress(ConnectionError):
            return received.read()
        return b""

    def assert_one_line(self, client, error, what):
        """The log has one line, which says the error and not who the client is."""
        said = self.log.getvalue()
        self.assertEqual(1, len(said.splitlines()), f"{what}:\n{said}")
        self.assertIn(error, said, what)
        self.assertNotIn(client[0], said, what)

    def test_a_client_gone_leaves_no_line_wherever_its_request_was(self):
        for (handler, listener_class, post), client in itertools.product(LISTENERS, CLIENTS):
            port = self.listen(handler, listener_class, client)
            for place, (sent, answered) in places(post).items():
                with self.subTest(listener=listener_class.__name__, client=client[0], gone=place):
                    sock = self.connect(port, sent)
                    self.assertTrue((self.answering if answered else self.began).wait(GRACE_S), "not taken")
                    go(sock)
                    self.gone.set()
                    self.assertTrue(self.ended.wait(GRACE_S), "the listener still waits for it")
                    self.assertEqual("", self.log.getvalue())
            self.assertTrue(self.answer(port).startswith(b"HTTP/1.0 "), listener_class.__name__)
            # its thread sets ended after the client has its answer: not once the next connection waits for its own
            self.assertTrue(self.ended.wait(GRACE_S), listener_class.__name__)

    def test_any_other_error_of_a_connection_is_one_line_without_the_clients_address(self):
        """One in the connection's thread outside a view (none is known), and no thread to be had for it."""
        failed = RuntimeError("a failure\n  on two lines")
        places_of_it = {"its thread": (server.LocalHandler, "parse_request"),
                        "no thread": (socketserver.ThreadingMixIn, "process_request")}
        for (handler, listener_class, _), client in itertools.product(LISTENERS, CLIENTS):
            port = self.listen(handler, listener_class, client)
            for place, (owner, name) in places_of_it.items():
                with self.subTest(listener=listener_class.__name__, client=client[0], failed=place):
                    with mock.patch.object(owner, name, side_effect=failed):
                        self.assertEqual(b"", self.answer(port))
                    self.assert_one_line(client, "RuntimeError: a failure on two lines", place)
            self.assertTrue(self.answer(port).startswith(b"HTTP/1.0 "), listener_class.__name__)

    def test_a_request_that_fails_is_one_line_without_the_address_its_headers_hold(self):
        """A proxy in front writes the visitor's address into the request: the line that says it failed has none."""
        names = (lb_headers()["ip"], "X-Forwarded-For", "Forwarded", "X-Real-IP")
        for (handler, listener_class, post), client in itertools.product(LISTENERS, CLIENTS):
            held = "".join(f"{name}: {client[0]}\r\n" for name in names).encode()
            port = self.listen(handler, listener_class, client)
            with self.subTest(listener=listener_class.__name__, client=client[0]), \
                    mock.patch.object(server, "load_cfg", side_effect=RuntimeError("no settings")), \
                    mock.patch.object(dashboard_server, "load_cfg", side_effect=RuntimeError("no settings")):
                answer = self.answer(port, post + held + b"Content-Length: 0\r\n\r\n")
                self.assertTrue(answer.startswith(b"HTTP/1.0 500 "), answer)
                self.assert_one_line(client, "RuntimeError: no settings", "a failing view")


class TheLogOfARunningServer(unittest.TestCase):
    """The log and the files of `agentcake serve` after clients went away on both its listeners, and after visits whose
    address the proxy in front wrote in a way that can't be read as one, or that can be read in more ways than one."""

    @classmethod
    def setUpClass(cls):
        cls.server = CakeServer(trust_lb=True)
        cls.addClassCleanup(cls.server.remove)
        for port in (cls.server.local_port, cls.server.public_port):
            for sent in (b"", HALF_A_REQUEST, WHOLE, UNREADABLE) * 5:
                sock = socket.create_connection((LOCAL_HOST, port), timeout=GRACE_S)
                sock.sendall(sent)
                go(sock)
        cls.answers = {
            address: http(cls.server.public + "/collect", visit(f"oddaddress{number}"),
                          {lb_headers()["ip"]: address, "Content-Type": "text/plain"}, "POST")[0]
            for number, address in enumerate(ODD_ADDRESSES)}
        cls.health = (http(cls.server.local + "/api/health")[0], http(cls.server.public + "/healthz")[0])
        cls.output = cls.server.stop()

    def test_the_listeners_go_on_answering(self):
        self.assertEqual((200, 200), self.health)
        self.assertEqual(dict.fromkeys(ODD_ADDRESSES, 204), self.answers)

    def test_the_log_says_nothing_of_the_clients_gone(self):
        self.assertIn("public listener", self.output)
        for word in ("Traceback", "Exception", "Error"):
            self.assertNotIn(word, self.output)

    def test_no_line_and_no_file_holds_a_visitors_address(self):
        for part in WRITTEN:
            self.assertNotIn(part, self.output)
            for folder, _, files in os.walk(self.server.home):
                for name in files:
                    with open(os.path.join(folder, name), "rb") as f:
                        self.assertNotIn(part, f.read().decode("latin-1"), name)


if __name__ == "__main__":
    unittest.main()

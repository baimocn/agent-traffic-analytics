"""The connections that wait until a listener takes them (its listen backlog), on each of AgentCake's listeners
(server.py's two and the dashboard's, dashboard_server.py): they hold what a browser asks for at once.

    python3 -I -m unittest discover -s tests -p test_listener_backlog.py -v      (from the AgentCake folder)
"""
import os
import socket
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cake_home  # noqa: E402, F401  (a data folder of this run's own)
import cake_server  # noqa: E402, F401  (puts the repository first)
from agentcake import dashboard_server, server  # noqa: E402
from agentcake.config import LOCAL_HOST  # noqa: E402

FILES = 8  # the local page's four or more scripts, its stylesheet and its three fonts, each on a connection of its own
WINDOWS = 4  # opened at once, as a browser does that opens its last session's again
WAIT_S = 2  # a connection on this computer takes no time; one dropped is tried again after a second or more


class Backlog(unittest.TestCase):
    def test_every_listener_holds_the_connections_of_a_few_windows_opened_at_once(self):
        """socketserver listens with a backlog of 5. What comes past it, Windows refuses, so a file of the page was
        missing and the dashboard stayed empty; macOS and Linux drop it, and the browser tries again a second later."""
        for listener_class in (server.Listener, server.PublicListener, dashboard_server.DashboardListener):
            with self.subTest(listener=listener_class.__name__):
                listener = listener_class((LOCAL_HOST, 0), server.LocalHandler)  # it listens, and takes none yet
                self.addCleanup(listener.server_close)
                for number in range(1, WINDOWS * FILES + 1):
                    try:
                        waiting = socket.create_connection((LOCAL_HOST, listener.server_port), timeout=WAIT_S)
                    except OSError as error:
                        self.fail(f"connection {number} wasn't held: {error}")
                    self.addCleanup(waiting.close)


if __name__ == "__main__":
    unittest.main()

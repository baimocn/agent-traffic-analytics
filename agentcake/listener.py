"""The listening socket of each of AgentCake's listeners: server.py's local and public ones and dashboard_server.py's.
It binds a port as AgentCake needs (one AgentCake to a port, IPv4 too on IPv6's [::], no reverse lookup of the address),
a burst's connections wait to be taken, closing it does not wait for the requests still being answered, and the log
never names a client (handle_error). The requests are answered by server.py's handlers; listener_cap.py bounds the
connections of the listeners that face the internet.

    Listener(address, handler, bind_and_activate=True)    http.server's ThreadingHTTPServer, as above
"""
import contextlib
import os
import socket
import socketserver
import sys
from http.server import ThreadingHTTPServer

from agentcake.wording import error_line, text


class Listener(ThreadingHTTPServer):
    """A listener whose close does not wait for the requests still being answered: their threads are daemon threads
    (ThreadingHTTPServer), so a client that keeps an idle connection open cannot hold serve() up when it stops.
    An IPv6 address (public_listen [::]:8080) gets an IPv6 socket. [::], all of this computer's addresses, takes IPv4
    too, as 0.0.0.0 takes all of IPv4's: the socket turns IPV6_V6ONLY off, as Python's http.server does on [::]
    (DualStackServer), Node.js's server.listen() by default (ipv6Only false) and Go's net.Listen("tcp", "[::]:8080").
    Left alone, each system would decide: Windows takes IPv6 alone by default, Linux as net.ipv6.bindv6only says.
    nginx's listen [::] takes IPv6 alone and wants a second listen line for IPv4, which one setting cannot give. A
    system without dual stack takes IPv6 alone there.
    Its listen backlog is the system's most (socket.SOMAXCONN; socketserver's is 5): a burst's connections wait there
    for the loop to take them. A browser asks for the local page's scripts, stylesheet and fonts at once, each on a
    connection of its own, and past a full backlog Windows refuses a connection, so the page lacks that file, while
    Linux and macOS drop it, and the client tries again a second or more later (nginx listens with 511, gunicorn and
    uvicorn with 2048)."""
    block_on_close = False
    request_queue_size = socket.SOMAXCONN

    def __init__(self, address, handler, bind_and_activate=True):
        if ":" in address[0]:  # an IPv6 address; no IPv4 address or host name has a colon
            self.address_family = socket.AF_INET6
        super().__init__(address, handler, bind_and_activate)

    def server_bind(self):
        """http.server sets SO_REUSEADDR, so that a restart may take the port while the last run's closed connections
        wait out TIME_WAIT. On Windows that option also lets a second socket take a port another one listens on, and two
        AgentCakes would both run on it. There the listener binds without options, as Go's net package and libuv do:
        Windows then refuses a second listener on the address and still lets a restart take the port. Its documentation
        ("Using SO_REUSEADDR and SO_EXCLUSIVEADDRUSE", learn.microsoft.com) shows that a second socket fares the same
        against a listener on one address with no option as with SO_EXCLUSIVEADDRUSE. That option would also count
        connections in TIME_WAIT (libuv, src/win/tcp.c), so a restart soon after a request would be refused.
        It binds as socketserver does, without http.server's naming of the server by socket.getfqdn(host), a reverse
        lookup of the address: on GitHub's macOS machines that of 127.0.0.1 took 35 s, the first time in each process,
        and serve answered nothing meanwhile. The name is CGI's SERVER_NAME only, which AgentCake has no use for: the
        address names it."""
        if os.name == "nt":
            self.allow_reuse_address = False
        if self.address_family == socket.AF_INET6:  # [::] takes IPv4 too (see the class); another address is its own
            with contextlib.suppress(OSError):  # a system without dual stack: IPv6 alone
                self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[0], self.server_address[1]  # IPv6 has two more

    def handle_error(self, request, client_address):
        """An error that ended a connection outside a view (server.guarded handles a view's). A client that went away
        before its request was whole, or while one that can't be read is refused, leaves no line, as one that goes
        while a view answers it leaves none: a tab closed, a network lost, a port scanner done. All that is read and
        written out here is the connection, so any OSError is its client gone, as asyncio takes one (its transports'
        _fatal_error). Any other error, such as no thread to be had for the connection, writes one line. socketserver's
        own writes a traceback for each, with the client's address, which AgentCake never stores (PRIVACY.md)."""
        error = sys.exception()
        if not isinstance(error, OSError):
            print(text("connection_failed", error=error_line(error)), file=sys.stderr, flush=True)

"""Caddy's log names no visitor (PRIVACY.md): that of the Caddy docker-compose.yml runs, and an owner's own once they
add the lines SERVER.md gives.

    python3 -I -m unittest discover -s tests -p test_deploy_caddy_log.py -v      (from the AgentCake folder)

AgentCake's sites keep no access log (test_deploy_route.py). But Caddy also writes a line about a request it can't
finish answering: with status 502 while AgentCake doesn't answer, as it restarts, and "aborting with incomplete
response" when a visitor leaves while the page script loads. Such a line names the visitor more than once: in the
request it describes (the address it came from, and the headers, once a proxy wrote the address there) and in the
error's own words, "write tcp 10.0.0.2:443->203.0.113.7:51234: write: broken pipe". Those words are a field of some
lines and the message of others (an upload over 1 MB whose client resets it), and Caddy's log filters change fields
only. So the log option of deploy/compose.caddyfile leaves out the two loggers that write these lines. When a Caddy is
at hand (CAKE_CADDY, or caddy on PATH), the real one reads Compose's two files and writes no such line, where without
the option it names each visitor; an owner's Caddy with SERVER.md's lines goes on writing the access logs of the
owner's sites, says no more of their programs that it can't reach, and has the addresses in a second log that lacks the
line. One address can still come into Caddy's log: that of a port scanner which opens a TLS connection for a
certificate challenge (ALPN acme-tls/1) that Caddy has not asked for. A visitor's browser never does.
"""
import contextlib
import http.server
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest

TESTS = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.dirname(TESTS), TESTS]
import test_deploy_route  # noqa: E402  (needs the path above)
from agentcake import site_setup  # noqa: E402
from cake_server import POLL_S, ROOT, SERVER_MD, read  # noqa: E402
from deploy_files import (CADDYFILE, COMPOSE_CADDYFILE, caddyfile_directives, directives,  # noqa: E402
                          server_settings)
from test_changelog_caddy_upgrade import flat  # noqa: E402
from test_deploy_caddy_scope import IMPORT  # noqa: E402
from test_deploy_route import CADDY_PORT_IN_USE, CADDY_PORT_TRIES, CADDY_TIMEOUT_S, caddy, free_port  # noqa: E402
from test_install_docs import code_blocks, section  # noqa: E402

VISITORS = ("203.0.113.7", "2001:db8:7::9")  # documentation addresses (RFC 5737, RFC 3849)
DOWN, LEFT = "http.log.error", "http.handlers.reverse_proxy"  # the loggers of the two kinds of line
OWN_SITE = "shop.example.com"  # an owner's other site, with a program of theirs behind it
WHO = {"remote_ip", "remote_port", "client_ip", "headers"}  # what a line's request says of who sent it


def log_options(path=None, text=None):
    """What the one log option among a Caddyfile's global options says."""
    (top,) = [d for d in caddyfile_directives(path, text) if d.tokens == ()]
    (log,) = directives(top.block, "log")
    return log.tokens, [d.tokens for d in log.block]


def without_log_option(main):
    """Compose's Caddyfile as it would be without its log option."""
    text, count = re.subn(r"\n\tlog \{\n.*?\n\t\}(?=\n)", "", main, flags=re.DOTALL)
    if count != 1:
        raise AssertionError(f"{count} log options")
    return text


def servers_own_log_lines():
    """SERVER.md's global options for an owner's own Caddy, as lines of a Caddyfile."""
    systemd = section(read(SERVER_MD), "Install with systemd")
    (block,) = [block for block in code_blocks(systemd) if any(line.strip() == "log {" for line in block)]
    return block


def own_site(directive):
    """The Caddyfile of an owner's other site, for a port, with directive alone in it."""
    return lambda port: f"http://{OWN_SITE}:{port} {{\n\t{directive}\n}}\n"


class Files(unittest.TestCase):
    def test_composes_caddy_writes_no_line_about_a_request(self):
        self.assertEqual((("log",), [("exclude", DOWN, LEFT)]), log_options(COMPOSE_CADDYFILE))

    def test_server_md_gives_an_owner_the_same_lines_for_their_own_caddy(self):
        """With systemd the global options are the owner's: the block as compose.caddyfile has it, what Caddy writes
        without it, what that costs, and what to do beside a log option of their own, which Caddy takes once."""
        self.assertEqual(log_options(COMPOSE_CADDYFILE), log_options(text="\n".join(servers_own_log_lines()) + "\n"))
        said = flat(section(read(SERVER_MD), "Install with systemd"))
        for sentence in ("The `log` block keeps visitors' IP addresses out of Caddy's log.",
                         "That line holds the visitor's IP address.",
                         "With the block, Caddy writes no such line for any of your sites. It also writes no line "
                         "about a program behind your sites that it can't reach, or about the health checks of such a "
                         "program (`health_uri`). Your access logs stay the same.",
                         "If your global options already have a `log` block without a name, or one with the name "
                         "`default`, add only the `exclude` line to it. If they have other `log` blocks too, add the "
                         "line to each of them that has no `include` line."):
            self.assertIn(sentence, said)

    def test_privacy_md_says_whose_log_can_hold_a_visitors_address(self):
        said = flat(read(os.path.join(ROOT, "PRIVACY.md")))
        never = said.index("The visitor's IP address is never stored.")
        self.assertLess(never, said.index("AgentCake's log doesn't hold it either, and neither does the log of the "
                                          "Caddy that AgentCake's Docker Compose file runs."))
        self.assertIn("Any other web server, proxy or CDN in front of AgentCake has logs of its own, which can hold "
                      "visitors' addresses.", said)


class StandIn(http.server.BaseHTTPRequestHandler):
    """A stand-in for AgentCake's public listener: an answer that never ends, for a visitor who leaves during it."""

    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Length", str(10 ** 9))
        self.end_headers()
        self.close_connection = True  # Caddy closes its connection once the visitor left
        with contextlib.suppress(OSError):
            while True:
                self.wfile.write(b" " * 10 ** 5)


@unittest.skipUnless(caddy(), "needs Caddy (set CAKE_CADDY to its executable)")
class RealCaddy(unittest.TestCase):
    """Compose's Caddy on 127.0.0.1, its two files changed only so that they run on a test computer: an http:// address
    on a free port for the site's name (no certificate), no admin endpoint, and a stand-in in AgentCake's place. And an
    owner's Caddy with sites of its own and SERVER.md's lines."""

    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="agentcake-caddy-log-")
        self.addCleanup(shutil.rmtree, self.folder, True)
        self.site = next(d for d in caddyfile_directives() if d.tokens != ()).tokens[0]
        self.clients = []  # the port each visitor's connection came from

    def run_caddy(self, main, sites):
        """(its process, its port, the path of its log) of a Caddy with main as its Caddyfile, and sites(port) beside
        it as the file an import of AgentCake's finds."""
        for attempt in range(1, CADDY_PORT_TRIES + 1):
            port = free_port()  # let go before Caddy binds it: another program may take it in between
            for name, text in (("agentcake.caddyfile", sites(port)),
                               ("Caddyfile", ("\n" + main).replace("\n{\n", "\n{\n\tadmin off\n", 1))):
                with open(os.path.join(self.folder, name), "w", encoding="utf-8") as f:
                    f.write(text)
            log_path = os.path.join(self.folder, f"{attempt}.log")
            log = open(log_path, "w", encoding="utf-8")
            self.addCleanup(log.close)
            env = dict(os.environ, HOME=self.folder, XDG_DATA_HOME=self.folder, XDG_CONFIG_HOME=self.folder)
            process = subprocess.Popen([caddy(), "run", "--config", os.path.join(self.folder, "Caddyfile"),
                                        "--adapter", "caddyfile"], stdout=log, stderr=subprocess.STDOUT, env=env)
            self.addCleanup(process.wait, CADDY_TIMEOUT_S)
            self.addCleanup(process.terminate)
            stopped = test_deploy_route.RealCaddy.wait_serving(process, log_path)
            if stopped is None:
                return process, port, log_path
            if CADDY_PORT_IN_USE not in stopped or attempt == CADDY_PORT_TRIES:
                raise RuntimeError("caddy run stopped: " + stopped)
        raise AssertionError("not reached")

    def connect(self, port):
        sock = socket.create_connection(("127.0.0.1", port), timeout=CADDY_TIMEOUT_S)
        self.clients.append(sock.getsockname()[1])
        return sock

    def ask(self, port, visitor, read_bytes, site=None):
        """A visitor's request for the page script, as a proxy that names them in its headers passes it on; they leave
        once they have read_bytes of the answer. The answer's status line."""
        path = server_settings()["path_prefix"] + site_setup.SCRIPT_PATH
        with self.connect(port) as sock:
            sock.sendall(f"GET {path} HTTP/1.1\r\nHost: {site or self.site}:{port}\r\n"
                         f"CF-Connecting-IP: {visitor}\r\nX-Forwarded-For: {visitor}\r\n\r\n".encode())
            answer = b""
            while len(answer) < read_bytes and (more := sock.recv(read_bytes)):
                answer += more
        return answer.split(b"\r\n", 1)[0]

    def stopped(self, process, log_path):
        """(Caddy's whole log, its lines as dicts) once it has ended: what it had to say of its requests is there."""
        process.terminate()
        process.wait(CADDY_TIMEOUT_S)
        whole = read(log_path)
        return whole, [json.loads(line) for line in whole.splitlines() if line.startswith("{")]

    def names(self, text):
        """Which of the visitors a text names: their address in a header, or the port their connection came from."""
        return {visitor for visitor in VISITORS if visitor in text} | {
            port for port in self.clients if re.search(rf"(?<![\d.]){port}(?!\d)", text)}

    def composes_log(self, main, agentcake, visits):
        """(log, lines) of Compose's Caddy with main as its Caddyfile and AgentCake's place at port agentcake, after
        visits(its port)."""
        def sites(port):
            text = read(CADDYFILE).replace(f"\n{self.site} {{", f"\nhttp://{self.site}:{port} {{")
            return text.replace(server_settings()["public_listen"], f"127.0.0.1:{agentcake}")
        self.clients.clear()
        process, port, log_path = self.run_caddy(main, sites)
        visits(port)
        return self.stopped(process, log_path)

    def assert_says_nothing_of(self, agentcake, visits, logger):
        """After visits(a port), Compose's Caddy has written nothing about them, where without its log option it has a
        line for each from logger, and names every one of them."""
        main = read(COMPOSE_CADDYFILE)
        whole, lines = self.composes_log(without_log_option(main), agentcake, visits)
        self.assertEqual(len(self.clients), [line.get("logger") for line in lines].count(logger), whole)
        self.assertEqual({*VISITORS, *self.clients}, self.names(whole), whole)
        whole, lines = self.composes_log(main, agentcake, visits)
        self.assertEqual([], [line for line in lines if line.get("logger") in (DOWN, LEFT) or "request" in line])
        self.assertEqual(set(), self.names(whole), whole)
        self.assertTrue(lines)  # its start and its end are there as before

    def stand_in(self):
        """The port of a stand-in in AgentCake's place."""
        agentcake = http.server.ThreadingHTTPServer(("127.0.0.1", 0), StandIn)
        threading.Thread(target=agentcake.serve_forever, kwargs={"poll_interval": POLL_S}, daemon=True).start()
        self.addCleanup(agentcake.server_close)
        self.addCleanup(agentcake.shutdown)
        return agentcake.server_port

    def test_requests_agentcake_did_not_answer(self):
        def visits(port):
            for visitor in VISITORS:
                self.assertIn(b" 502 ", self.ask(port, visitor, len("HTTP/1.1 502 Bad Gateway\r\n")))
        with socket.socket() as nobody:  # bound and not listening: a connection to it is refused
            nobody.bind(("127.0.0.1", 0))
            self.assert_says_nothing_of(nobody.getsockname()[1], visits, DOWN)

    def test_visitors_who_left_during_the_answer(self):
        def visits(port):
            for visitor in VISITORS:
                self.assertIn(b" 200 ", self.ask(port, visitor, 10 ** 5))
        self.assert_says_nothing_of(self.stand_in(), visits, LEFT)

    def test_an_owners_access_logs_stay_the_same(self):
        """SERVER.md's lines among an owner's global options, and two sites of theirs: one whose access log goes to
        Caddy's own log, and one whose access log has an output of its own."""
        sites = {"plain.example.com": "log", "own.example.com": "log {\n\t\toutput stderr\n\t}"}
        process, port, log_path = self.run_caddy(
            "\n".join(servers_own_log_lines()) + f"\n{IMPORT}\n", lambda port: "\n".join(
                f'http://{name}:{port} {{\n\t{log}\n\trespond "hello"\n}}\n' for name, log in sites.items()))
        for name in sites:
            self.assertIn(b" 200 ", self.ask(port, VISITORS[0], len("HTTP/1.1 200 OK\r\n"), name))
        _, lines = self.stopped(process, log_path)
        access = {line["request"]["host"]: line for line in lines if line.get("logger", "").startswith("http.log.access")}
        self.assertEqual({f"{name}:{port}" for name in sites}, set(access))
        for line in access.values():
            self.assertLessEqual(WHO, set(line["request"]))

    def test_an_owners_other_log_has_the_addresses_until_it_has_the_line_too(self):
        """A second log among the global options takes every line that it doesn't leave out itself."""
        block = servers_own_log_lines()
        (exclude,) = [line for line in block if line.strip().startswith("exclude ")]
        with socket.socket() as nobody:
            nobody.bind(("127.0.0.1", 0))
            site = f"reverse_proxy 127.0.0.1:{nobody.getsockname()[1]}"
            for more, named in (("", True), (exclude, False)):
                self.clients.clear()
                second = os.path.join(self.folder, f"second-{named}.log")
                options = [*block[:-1], "\tlog second {", f"\t\toutput file {second}", more, "\t}", block[-1]]
                process, port, log_path = self.run_caddy("\n".join([*options, IMPORT, ""]), own_site(site))
                self.assertIn(b" 502 ", self.ask(port, VISITORS[0], len("HTTP/1.1 502 Bad Gateway\r\n"), OWN_SITE))
                whole, _ = self.stopped(process, log_path)
                self.assertEqual(set(), self.names(whole), whole)
                self.assertEqual({VISITORS[0], *self.clients} if named else set(), self.names(read(second)))

    def test_the_lines_cost_an_owner_what_caddy_says_of_their_programs(self):
        """One that Caddy can't reach, with a health check: once it has failed, a request is answered 503 for it."""
        with socket.socket() as nobody:
            nobody.bind(("127.0.0.1", 0))
            site = f"reverse_proxy 127.0.0.1:{nobody.getsockname()[1]} {{\n\t\thealth_uri /up\n\t}}"
            for options, said in (("{\n}", {DOWN, f"{LEFT}.health_checker.active"}),
                                  ("\n".join(servers_own_log_lines()), set())):
                process, port, log_path = self.run_caddy(f"{options}\n{IMPORT}\n", own_site(site))
                until = time.monotonic() + CADDY_TIMEOUT_S
                while b" 503 " not in self.ask(port, VISITORS[0], len("HTTP/1.1 503 "), OWN_SITE):
                    self.assertLess(time.monotonic(), until, "its health check didn't fail")
                    time.sleep(POLL_S)
                _, lines = self.stopped(process, log_path)
                loggers = {line.get("logger", "") for line in lines}
                self.assertEqual(said, {name for name in loggers if name.startswith((DOWN, LEFT))})


if __name__ == "__main__":
    unittest.main()

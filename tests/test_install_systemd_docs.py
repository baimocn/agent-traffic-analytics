"""INSTALL.md on a server that already runs AgentCake with systemd (deploy/cake.service), the second of SERVER.md's two
setups. Until 0.6.8 the guide looked for an AgentCake on the server with Docker's commands alone, and had a server
without Docker get it; only SERVER.md's Upgrading had the steps for systemd. The guide now looks for both, leaves
Docker out where systemd runs AgentCake, and gives SERVER.md's command for AgentCake's own commands there.

    python3 -I -m unittest discover -s tests -p test_install_systemd_docs.py -v      (from the AgentCake folder)
"""
import os
import re
import sys
import unittest

TESTS = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.dirname(TESTS), TESTS]
from cake_server import ROOT, read  # noqa: E402  (needs the path above)
from manual_docs import SERVER_MD, paragraphs, read_here  # noqa: E402
from test_install_docs import INSTALL_MD, part, section  # noqa: E402

UNIT = os.path.join(ROOT, "deploy", "cake.service")
DOCKER_INSTALL = "docs.docker.com/engine/install"  # Docker's guide, wherever INSTALL.md has Docker installed
COMPOSE, SYSTEMD = "docker compose ls", "systemctl cat cake"


def flat(text):
    """The text with each run of white space as one space, as a reader sees a wrapped paragraph."""
    return " ".join(text.split())


def rows(markdown, first_header):
    """The table whose first column has this header, as {first cell: the other cells}."""
    table = re.search(rf"^\| {re.escape(first_header)} \|.*\n\|[-|]+\|\n((?:\|.*\|\n)+)", markdown, re.M)
    if not table:
        raise AssertionError(f"no table whose first column is {first_header!r}")
    cells = [[cell.strip() for cell in line.strip().strip("|").split("|")] for line in table.group(1).splitlines()]
    return {first: others for first, *others in cells}


class SystemdServer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.install, cls.server_md = read(INSTALL_MD), read_here(SERVER_MD)
        cls.server = part(cls.install, "Set up the server")

    def test_the_server_is_looked_at_for_both_ways_agentcake_runs(self):
        """Each of SERVER.md's two setups has its own command, in the part that decides on an upgrade and in the checks
        of an existing server. Without Docker the first one fails, which says nothing about systemd's: the guide says
        so, or an agent takes the failure for a server without AgentCake."""
        self.assertEqual(os.path.basename(UNIT), SYSTEMD.split()[-1] + ".service")
        ways = rows(self.server, "How AgentCake runs")
        self.assertEqual({way: re.findall(r"`([^`]+)`", cells[0]) for way, cells in ways.items()},
                         {"Docker Compose": [COMPOSE], "systemd": [SYSTEMD]})
        self.assertIn(os.path.basename(UNIT), ways["systemd"][1])
        self.assertIn("with `--version` in place of `serve`", ways["systemd"][1])
        with open(UNIT, encoding="utf-8") as f:
            self.assertRegex(f.read(), r"(?m)^ExecStart=\S+ .* serve$")
        self.assertIn("On a server without Docker, the first command fails. Run the second one too:", flat(self.server))
        running = rows(self.server, "Check")["AgentCake already running"]
        self.assertEqual(re.findall(r"`([^`]+)`", running[0]), [COMPOSE, SYSTEMD])

    def test_no_server_gets_docker_for_an_agentcake_that_systemd_runs(self):
        """Every paragraph that has Docker installed says in the same breath where not to."""
        told = [flat(text) for text in paragraphs(self.install) if DOCKER_INSTALL in text]
        self.assertGreaterEqual(len(told), 2, told)
        for text in told:
            with self.subTest(paragraph=text[:80]):
                self.assertRegex(text, r"systemd[^.]*\bneeds no Docker\b")
        self.assertIn("With systemd, AgentCake needs no Docker: don't install it, and don't start AgentCake with Docker "
                      "Compose next to the service.", flat(self.server))

    def test_its_commands_are_the_ones_server_md_gives(self):
        """The guide's commands for AgentCake on the server have Docker Compose's form. For systemd it gives SERVER.md's
        alias written out, for the unpacked wheel and for a virtual environment, and the first is the program that
        the service starts, as its user, with its data folder."""
        systemd = section(self.server_md, "Install with systemd")
        unpacked, = re.findall(r"^alias agentcake='([^']+)'$", systemd, re.M)
        venv, = re.findall(r"The alias becomes `([^`]+)`", flat(systemd))
        self.assertIn(f"`{unpacked}`", flat(self.server))
        self.assertIn(f"`{venv}`", flat(self.server))
        with open(UNIT, encoding="utf-8") as f:
            unit = dict(re.findall(r"^(User|Environment|ExecStart)=(.*)$", f.read(), re.M))
        self.assertEqual(unpacked, f"sudo -u {unit['User']} env {unit['Environment']} "
                                   + unit["ExecStart"].removeprefix("/usr/bin/").removesuffix(" serve"))

    def test_nothing_before_the_plan_needs_sudo(self):
        """An agent that upgraded such a server asked its owner whether it may use sudo to read the version and the
        settings before its plan. Neither is needed then: the guide says so, next to the commands with sudo."""
        self.assertIn("In your plan, list the commands that use `sudo`, and run none of them before the site owner "
                      "approves it. You don't need them for your plan: `systemctl cat cake` and `--version` work "
                      "without `sudo`, and you read the settings after the approval, in "
                      "[Set the shop's pages](#set-the-shops-pages).", flat(self.server))
        self.assertTrue(flat(part(self.install, "Set the shop's pages").split("First, ", 1)[1]).startswith(
                        "run `agentcake config get`."))

    def test_the_shops_pages_and_sudo_are_told_for_it_too(self):
        """What the guide does after an upgrade, the shop's pages, and the rule about sudo named Docker alone."""
        self.assertIn("With systemd, use the command that [Set up the server](#set-up-the-server) gives in its place.",
                      flat(part(self.install, "Set the shop's pages")))
        self.assertIn("On an existing server, ask the site owner before using `sudo` for Docker or for systemd.",
                      flat(section(self.install, "Never")))


if __name__ == "__main__":
    unittest.main()

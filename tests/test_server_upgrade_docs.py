"""What SERVER.md's Upgrading section does on a server that runs AgentCake with systemd: it runs the new release's
commands in the folder that the new release was unpacked into, by the commands of the way the program was installed,
and its rollback checks and reloads Caddy only if it changed Caddy back. tests/test_manual_upgrade_docs.py holds the
tests of the upgrade on a computer, in docs/manual-install.md, its Chinese translation and INSTALL.md. Going back from
0.6.8 needs no backup restored, and SERVER.md and CHANGELOG.md both say so.

    python3 -I -m unittest discover -s tests -v      (from the AgentCake folder)
"""
import os
import re
import sys
import unittest

TESTS = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.dirname(TESTS), TESTS]
from manual_docs import SERVER_MD, paragraphs, prose_sentences, read_here  # noqa: E402  (needs the path above)
from test_changelog_caddy_upgrade import CHANGELOG_MD, flat, release_entry  # noqa: E402
from test_install_docs import section  # noqa: E402


class ServerUpgradeDocuments(unittest.TestCase):
    """SERVER.md's upgrade with systemd puts the new program in place the way the old one was installed."""

    def test_the_systemd_upgrade_runs_in_the_new_release_by_the_way_the_program_was_installed(self):
        """SERVER.md's systemd upgrade first has the new release unpacked into a folder of its own, where its commands
        run, and each of its two ways to put the new program in place says which installation it is for before its
        commands stop the service, each with its own commands: the wheel unpacked into a folder is unpacked there
        again, the one in a virtual environment installed with its pip. Run elsewhere, or for the other installation,
        they would stop AgentCake and find no wheel, or update a copy that the service does not run. Its rollback
        checks and reloads Caddy in the sentence that changes Caddy back, so only then."""
        upgrading = section(read_here(SERVER_MD), "Upgrading")
        systemd = [text for text in paragraphs(upgrading) if text.startswith("With systemd")]
        self.assertEqual(len(systemd), 1, systemd)
        self.assertIn("unpack the new release", systemd[0])
        pieces = re.split(r"(^```sh\n.*?^```$)", upgrading, flags=re.M | re.S)
        pairs = [(paragraphs(pieces[at - 1])[-1], piece) for at, piece in enumerate(pieces)
                 if piece.startswith("```") and "sudo systemctl stop cake" in piece]
        self.assertEqual(len(pairs), 2, pairs)
        found = {}
        for lead, block in pairs:
            into = re.match(r"If you unpacked the wheel into `([^`]+)`", lead)
            if into:
                found["unpacked"] = re.search(rf"-m zipfile -e [^\n]* {re.escape(into.group(1))}\n", block)
            elif lead.startswith("If you installed the wheel in a virtual environment"):
                found["venv"] = re.search(r"/venv/bin/pip install ", block)
        self.assertEqual(sorted(found), ["unpacked", "venv"], [lead for lead, _ in pairs])
        self.assertTrue(all(found.values()), found)
        reload = [s for _, s in prose_sentences(upgrading, False) if "check Caddy and reload it" in s]
        self.assertTrue(reload and all(s.startswith("If you updated AgentCake's site") for s in reload), reload)

    def test_going_back_from_0_6_8_needs_no_backup_restored(self):
        """0.6.8 changes neither the database nor what a server with systemd has of deploy/ (compose.caddyfile is
        Docker Compose's, and each release folder has its own), so 0.6.7 opens the database as 0.6.8 left it.
        SERVER.md says so before the steps that restore the backup: an owner who follows those loses the visits
        recorded since the upgrade. CHANGELOG.md's entry, which sends the owner there, says the same."""
        upgrading = flat(section(read_here(SERVER_MD), "Upgrading"))
        said = upgrading.index("Back from 0.6.8 to 0.6.7, you don't need to restore the backup: 0.6.7 opens the "
                               "database as 0.6.8 left it, with the visits recorded since, and classifies the "
                               "sessions again. With systemd, also leave Caddy and `cake.service` as they are: both "
                               "releases have the same `deploy/Caddyfile` and `deploy/cake.service`.")
        self.assertLess(upgrading.index("Restore the backup before the previous program starts"), said)
        self.assertLess(said, upgrading.index("With systemd, stop the service, and restore the backup."))
        self.assertLess(said, upgrading.index("Run `docker compose down` in the new folder, and restore the backup."))
        self.assertIn("To go back to 0.6.7, put its program back as SERVER.md's [Upgrading](SERVER.md#upgrading) says. "
                      "You don't need to restore the backup: 0.6.7 opens the database as 0.6.8 left it, with the "
                      "visits recorded since the upgrade, and classifies the sessions again.",
                      flat(release_entry(read_here(CHANGELOG_MD), "0.6.8")))


if __name__ == "__main__":
    unittest.main()

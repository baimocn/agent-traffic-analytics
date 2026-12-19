#!/usr/bin/env python3
"""The dashboard in every browser and on phones, whatever happens to its fonts and however long its server takes: the
whole matrix, from an AgentCake that this starts or from one that already runs.

    python3 -I tests/browser/dashboard_matrix.py --start <agentcake.pyz> --json <rows.json>
    python3 -I tests/browser/dashboard_matrix.py --start agentcake/__main__.py --json <rows.json>     (this checkout)
    python3 -I tests/browser/dashboard_matrix.py --url https://agentcake.example.com [--through <port>]
        [--storage-state <state.json>] --json <rows.json>

--start runs that AgentCake in a data folder of its own (a new temporary one, deleted at the end) on free ports of
127.0.0.1, its dashboard at a web address; the browsers' requests are handed to it as Caddy does. --url opens a
dashboard that runs: at its web address, or at 127.0.0.1. Where nothing answers at the address yet, --through names the
port of 127.0.0.1 its dashboard_listen has, and the requests are handed to it in the same way. With --storage-state (a
file of Playwright's, with a login in it) the dashboard is opened with that login. dashboard_matrix.mjs says what each
row does and matrix_scenarios.mjs what the scenarios are; --browsers, --devices and --scenarios, each a list with
commas, run only those (and the scenario in-time, which the others are compared with). --android opens Chrome on the
device or emulator adb sees, and takes no --storage-state. --out keeps the screenshots.

The JSON file is a list, one object for each browser, device and scenario: {platform, browser, version, device,
scenario, result, problems, login_ms, dashboard_ms}; result is "pass", "fail" or "not run" (a browser that did not
start, or a run that ended early), the times are until the page showed, null where it did not. The exit code is 0 only
when every row passed. The file is emptied as the run begins: after one that failed as a whole it holds no rows.

Needs node, web/'s packages (npm ci --ignore-scripts in web/) and the browsers (npx playwright-core install chromium
firefox webkit, there too; on Linux with --with-deps).
"""
import argparse
import contextlib
import itertools
import json
import os
import platform
import queue
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DRIVER = os.path.join(HERE, "dashboard_matrix.mjs")
ADDRESS = "https://agentcake.example.com"  # the dashboard_url of the AgentCake started here: nothing answers at it
START_S, ASK_S, STOP_S, POLL_S = 60, 2, 10, 0.1
WAIT_MS = 20000  # how long a page may take to show, if --wait-ms doesn't say
ROW_S, ROW_WAITS = 180, 12  # no row takes longer than this and so many times that: then the driver hangs
KEY = ("browser", "device", "scenario")
LISTS = ("browsers", "devices", "scenarios")
PASS, NOT_RUN = "pass", "not run"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def answers(port):
    """Whether the dashboard listener on port answers a request for its pages."""
    request = urllib.request.Request(f"http://127.0.0.1:{port}/", headers={"Host": ADDRESS.partition("//")[2]})
    try:
        # no proxy: one that this computer's settings name can't reach its 127.0.0.1
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=ASK_S) as response:
            return response.status == 200
    except OSError:  # not yet, or an error answer
        return False


def stop(process):
    """Ends a process this started: asks it to, and kills it when it has not within STOP_S, or when this is itself
    stopped meanwhile."""
    if process.stdin:
        process.stdin.close()  # the driver ends when that does, on every system, its browsers closed
        with contextlib.suppress(subprocess.TimeoutExpired):
            process.wait(timeout=STOP_S)
    try:
        process.terminate()
        with contextlib.suppress(subprocess.TimeoutExpired):
            process.wait(timeout=STOP_S)
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()


@contextlib.contextmanager
def started(agentcake):
    """agentcake (an agentcake.pyz, or a checkout's agentcake/__main__.py) running with a dashboard at ADDRESS, in a
    data folder of its own; gives the port of its dashboard listener."""
    environment = {key: value for key, value in os.environ.items() if key not in ("CAKE_PORT", "CAKE_WEB_DIR")}
    command, port, process = [sys.executable, "-I", os.path.abspath(agentcake)], free_port(), None
    home = environment["CAKE_HOME"] = tempfile.mkdtemp(prefix="agentcake-matrix-")
    try:
        # lists_auto_update off: a test never goes online (agentcake/updates.py)
        for key, value in (("port", free_port()), ("dashboard_listen", f"127.0.0.1:{port}"), ("dashboard_url", ADDRESS),
                           ("lists_auto_update", "false")):
            subprocess.run([*command, "config", "set", key, str(value)], env=environment, check=True,
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, timeout=START_S)
        said = os.path.join(home, "serve.txt")
        with open(said, "w", encoding="utf-8") as log:
            process = subprocess.Popen([*command, "serve"], env=environment, stdout=log, stderr=log)
        deadline = time.monotonic() + START_S
        while not answers(port):
            if process.poll() is not None or time.monotonic() > deadline:
                with open(said, encoding="utf-8", errors="replace") as log:
                    raise RuntimeError(f"{agentcake} does not answer: {log.read()}")
            time.sleep(POLL_S)
        yield port
    finally:
        try:
            if process is not None and process.poll() is None:
                stop(process)
        finally:
            shutil.rmtree(home, ignore_errors=True)
            if os.path.exists(home):
                print(f"could not delete {home}", file=sys.stderr)


def this_computer():
    """The system and the processor, as a row names them: "macOS 26.5 arm64", "Ubuntu 24.04.3 LTS x86_64"."""
    system = platform.system()
    if system == "Darwin":
        name = f"macOS {platform.mac_ver()[0]}"
    elif system == "Linux":
        name = platform.freedesktop_os_release().get("PRETTY_NAME", system)
    else:
        name = f"{system} {platform.version()}"
    return f"{name} {platform.machine()}"


def lines_of(stream):
    """A stream's lines as they come, then None, in a queue: waiting for a queue can have a time limit."""
    lines = queue.Queue()

    def read():
        for line in itertools.chain(stream, [None]):
            lines.put(line)
    threading.Thread(target=read, daemon=True).start()
    return lines


def rows(options, tell=lambda row: None):
    """The driver's rows, with the platform; tell(row) as each comes. A row it planned and did not give is "not run".
    The driver never outlives this: one that says nothing for longer than any row takes is stopped, and so is one that
    still runs when this fails or is stopped itself; its stdin ends with this even when this is killed."""
    options = {"wait-ms": WAIT_MS, **options}
    command = ["node", DRIVER]
    for name, value in options.items():
        if value:
            command += [f"--{name}", str(value)]
    quiet_s = ROW_S + ROW_WAITS * options["wait-ms"] / 1000
    planned, found, where, why = [], {}, this_computer(), None
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
                          encoding="utf-8") as driver:
        try:
            lines = lines_of(driver.stdout)
            while (line := lines.get(timeout=quiet_s)) is not None:
                said = json.loads(line)
                if "planned" in said:
                    planned = [tuple(row) for row in said["planned"]]
                    continue
                key = tuple(said[name] for name in KEY)
                if key not in planned or key in found:
                    raise RuntimeError(f"the driver did not plan this row, or gave it twice: {key}")
                found[key] = {"platform": where, **said}
                tell(found[key])
            driver.wait(timeout=STOP_S)
        except queue.Empty:
            why = f"no row ended within {quiet_s:g} s"
        finally:
            if driver.poll() is None:
                stop(driver)
    if why is None and driver.returncode:
        why = f"exit code {driver.returncode}"
    if not planned or (why and len(found) == len(planned)):
        raise RuntimeError(f"the driver failed: {why or 'it planned no rows'}")
    for key in planned:
        if key not in found:
            found[key] = {"platform": where, **dict(zip(KEY, key)), "version": None, "result": NOT_RUN,
                          "problems": [f"the run ended before it ({why or 'without saying why'})"],
                          "login_ms": None, "dashboard_ms": None}
            tell(found[key])
    return [found[key] for key in planned]


def line(row):
    parts = (("login page", "login_ms"), ("dashboard", "dashboard_ms"))
    times = ", ".join(f"{what} {row[key]} ms" for what, key in parts if row.get(key) is not None)
    return "\n    ".join([f"{row['result']:8}{row['browser']} {row.get('version') or ''} on {row['device']}, "
                          f"{row['scenario']}: {times}", *row["problems"]])


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    where = parser.add_mutually_exclusive_group(required=True)
    where.add_argument("--start", metavar="PATH", help="an agentcake.pyz, or a checkout's agentcake/__main__.py")
    where.add_argument("--url", help="the address of a dashboard that runs")
    parser.add_argument("--through", metavar="PORT", type=int, help="with --url: the port its requests are handed to")
    parser.add_argument("--storage-state", metavar="FILE", help="with --url: Playwright's storage state with a login")
    parser.add_argument("--json", metavar="FILE", required=True, help="where the rows go")
    parser.add_argument("--out", metavar="FOLDER", help="where the screenshots go")
    parser.add_argument("--android", action="store_true", help="Chrome on the Android device adb sees")
    parser.add_argument("--wait-ms", type=int, default=WAIT_MS, help=f"how long a page may take to show ({WAIT_MS})")
    for name in LISTS:
        parser.add_argument(f"--{name}", metavar="A,B", help=f"only these {name}")
    args = parser.parse_args(argv)
    if args.android and args.storage_state:
        parser.error("--android takes no --storage-state")
    try:
        with open(args.json, "w", encoding="utf-8"):
            pass
    except OSError as error:
        parser.error(f"--json: {error}")
    options = {"out": args.out and os.path.abspath(args.out), "wait-ms": args.wait_ms,
               "android": args.android and "yes",
               "storage-state": args.storage_state and os.path.abspath(args.storage_state),
               **{name: getattr(args, name) for name in LISTS}}

    def tell(row):
        print(line(row), flush=True)

    if args.start:
        with started(args.start) as port:
            done = rows({"url": ADDRESS, "through": port, **options}, tell)
    else:
        done = rows({"url": args.url, "through": args.through, **options}, tell)
    with open(args.json, "w", encoding="utf-8") as f:
        json.dump(done, f, indent=1, ensure_ascii=False)
        f.write("\n")
    passed = sum(row["result"] == PASS for row in done)
    print(f"{passed} of {len(done)} rows passed: {args.json}")
    return 0 if passed == len(done) else 1


if __name__ == "__main__":
    # asked to end (kill, a terminal that closes, Windows' Ctrl+Break), it stops the driver and AgentCake and deletes
    # its folder all the same
    for name in ("SIGTERM", "SIGHUP", "SIGBREAK"):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), lambda number, frame: sys.exit(128 + number))
    sys.stdout.reconfigure(errors="backslashreplace")  # what a browser says may not fit a Windows console's encoding
    sys.exit(main())

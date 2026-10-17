"""The site's two open-settings buttons open the Companion's options page through the worker, for the bridge only.

The Settings page's "Open Companion settings" (YN_OPEN_SETTINGS) and the
sign-up onboarding card's Track (YN_TRACKING_ONBOARD_ON) reach the site bridge,
a content script, which called chrome.runtime.openOptionsPage() itself; a
content script has no such call and a try/catch hid it, so neither button
opened anything. The bridge now sends OPEN_OPTIONS_PAGE and the worker opens
the page only for the bridge on YoungNug's own hosts (sender_kind.js's
ynSenderIsAppBridge, held to the manifest's own content_scripts entry for the
bridge). run_open_options_sender.mjs hands the real built worker senders shaped
as Chrome shapes them, and runs the real built bridge in a page on youngnug.com
wired to that worker.

Each check is seen refusing a plant in a copy of the built extension: the
host check removed (a content script on another site and the options page get
through), the whole sender check removed (every refusal fails, the empty sender
too), the tab check removed (a page outside any tab gets through), and the
message type renamed in the bridge only (the worker still passes its own cases,
and both buttons open nothing).
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
RUNNER = ROOT / "tests" / "ext_fixtures" / "run_open_options_sender.mjs"

needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")

OPENED = ": the options page opened once, nothing stored, nothing registered, nothing fetched"
REFUSED = ": refused, the options page not opened and nothing stored"
BRIDGE_HOSTS = [
    "the bridge on youngnug.com's Settings page",
    "the bridge on a youngnug.com subdomain",
    "the bridge on the loopback dev site",
]
WRONG_HOST = [
    "a content script on a LinkedIn jobs page",
    "a content script on a look-alike host",
    "a content script on a host ending in youngnug.com",
    "a content script on youngnug.com over http",
    "a content script on a loopback port the bridge does not run on",
    "the Companion's own options page in a tab",
]
NO_TAB = "a youngnug.com page outside any tab"
OTHER_EXT = "another extension's content script on youngnug.com"
POPUP = "the Companion's own popup"
EMPTY = "an empty sender"
SETTINGS = (
    "the Settings page's YN_OPEN_SETTINGS through the built bridge: the options page opened once, "
    "nothing stored, tracking not switched on"
)
CARD = (
    "the onboarding card's YN_TRACKING_ONBOARD_ON through the built bridge: the intent stored, then the options "
    "page opened once, nothing else stored, tracking not switched on"
)
NO_DIRECT_CALL = "the built bridge never reaches for chrome.runtime.openOptionsPage (reads: 0, 0)"

HOST_CHECK = "return patterns.some((p) => ynUrlMatchesPattern(u, p));"
SENDER_CHECK = "if (!ynSenderIsAppBridge(sender)) {"
TAB_CHECK = "if (!sender.tab) return false;"
BRIDGE_ASK = '"OPEN_OPTIONS_PAGE"'


def _run(ext_dir: Path | None = None) -> subprocess.CompletedProcess:
    env = dict(os.environ)
    if ext_dir is not None:
        env["YN_EXT_DIR"] = str(ext_dir)
    return subprocess.run(
        ["node", str(RUNNER)], capture_output=True, text=True, cwd=str(ROOT), timeout=180, env=env
    )


def _planted(tmp_path: Path, rel: str, old: str, new: str) -> Path:
    scratch = tmp_path / "extension"
    shutil.copytree(EXT, scratch)
    target = scratch / rel
    text = target.read_text(encoding="utf-8")
    assert text.count(old) == 1, f"{old!r} is not in the built {rel} once"
    target.write_text(text.replace(old, new), encoding="utf-8", newline="\n")
    return scratch


def _ok(out: str, line: str) -> bool:
    return "ok   " + line in out


def _fail(out: str, line: str) -> bool:
    return "FAIL " + line in out


@needs_node
def test_the_bridge_on_its_own_hosts_opens_the_options_page_and_every_other_sender_is_refused():
    proc = _run()
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "FAIL" not in proc.stdout
    for who in BRIDGE_HOSTS:
        assert _ok(proc.stdout, who + OPENED), who
    for who in WRONG_HOST + [NO_TAB, OTHER_EXT, POPUP, EMPTY]:
        assert _ok(proc.stdout, who + REFUSED), who
    for line in (SETTINGS, CARD, NO_DIRECT_CALL):
        assert _ok(proc.stdout, line), line
    assert "run_open_options_sender: all pass (16 checks)" in proc.stdout


@needs_node
def test_the_host_check_removed_lets_another_site_and_the_options_page_through(tmp_path):
    proc = _run(_planted(tmp_path, "background.js", HOST_CHECK, "return true;"))
    assert proc.returncode != 0, proc.stdout
    for who in WRONG_HOST:
        assert _fail(proc.stdout, who + REFUSED), who
    for who in BRIDGE_HOSTS:
        assert _ok(proc.stdout, who + OPENED), who
    for who in (NO_TAB, OTHER_EXT, POPUP, EMPTY):
        assert _ok(proc.stdout, who + REFUSED), who


@needs_node
def test_the_sender_check_removed_fails_every_refusal_the_empty_sender_too(tmp_path):
    proc = _run(_planted(tmp_path, "background.js", SENDER_CHECK, "if (false) {"))
    assert proc.returncode != 0, proc.stdout
    for who in WRONG_HOST + [NO_TAB, OTHER_EXT, POPUP, EMPTY]:
        assert _fail(proc.stdout, who + REFUSED), who
    for who in BRIDGE_HOSTS:
        assert _ok(proc.stdout, who + OPENED), who


@needs_node
def test_the_tab_check_removed_lets_a_page_outside_any_tab_through(tmp_path):
    proc = _run(_planted(tmp_path, "background.js", TAB_CHECK, ""))
    assert proc.returncode != 0, proc.stdout
    assert _fail(proc.stdout, NO_TAB + REFUSED)
    for who in WRONG_HOST + [OTHER_EXT, POPUP, EMPTY]:
        assert _ok(proc.stdout, who + REFUSED), who


@needs_node
def test_the_message_type_renamed_in_the_bridge_only_opens_nothing_from_either_button(tmp_path):
    proc = _run(_planted(tmp_path, "content/app_bridge.js", BRIDGE_ASK, '"OPEN_OPTIONS"'))
    assert proc.returncode != 0, proc.stdout
    assert _fail(proc.stdout, SETTINGS)
    assert _fail(proc.stdout, CARD)
    for who in BRIDGE_HOSTS:
        assert _ok(proc.stdout, who + OPENED), who
    for who in WRONG_HOST + [NO_TAB, OTHER_EXT, POPUP, EMPTY]:
        assert _ok(proc.stdout, who + REFUSED), who
    assert _ok(proc.stdout, NO_DIRECT_CALL)

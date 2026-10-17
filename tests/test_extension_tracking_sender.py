"""TRACKING_SET accepts the Companion's own pages and refuses a content script.

The options page is an options_page, which Chrome opens in a tab, so its
TRACKING_SET carries sender.tab; from 0.20.0 the worker refused any tab sender
and the options page could not switch tracking on. The worker now decides by
the sender's address (sender_kind.js's ynSenderIsExtensionPage).
run_tracking_set_sender.mjs hands the real built worker senders shaped as
Chrome shapes them and requires the options page in a tab and the popup to be
accepted (stored, the site's script registered), and every web-page sender to
be refused with nothing stored.

Each check is seen refusing a plant in a copy of the built worker: the old
sender.tab check put back (the options page case fails), a check that lets
every sender through (the content script cases fail), and "refuse a tab unless
it is an extension page" (the web frame outside any tab gets through).
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
RUNNER = ROOT / "tests" / "ext_fixtures" / "run_tracking_set_sender.mjs"
CHECK = "if (!ynSenderIsExtensionPage(sender)) {"

needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")

OPTIONS = "the options page in a tab: accepted, stored on with Reed on, and Reed's script registered"
POPUP = "the popup, with no tab: accepted, stored on with Reed on, and Reed's script registered"
LINKEDIN = "a content script on a LinkedIn jobs page: refused, nothing stored and nothing registered"
FRAME = "a content script in a web frame outside any tab: refused, nothing stored and nothing registered"
OFF = "a content script switching tracking off: refused, the stored switch and Reed's script unchanged"


def _run(ext_dir: Path | None = None) -> subprocess.CompletedProcess:
    env = dict(os.environ)
    if ext_dir is not None:
        env["YN_EXT_DIR"] = str(ext_dir)
    return subprocess.run(
        ["node", str(RUNNER)], capture_output=True, text=True, cwd=str(ROOT), timeout=180, env=env
    )


def _planted(tmp_path: Path, new: str) -> Path:
    scratch = tmp_path / "extension"
    shutil.copytree(EXT, scratch)
    worker = scratch / "background.js"
    text = worker.read_text(encoding="utf-8")
    assert text.count(CHECK) == 1, "TRACKING_SET's sender check is not in the built worker once"
    worker.write_text(text.replace(CHECK, new), encoding="utf-8", newline="\n")
    return scratch


@needs_node
def test_the_options_page_in_a_tab_and_the_popup_are_accepted_and_a_content_script_refused():
    proc = _run()
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "FAIL" not in proc.stdout
    for line in (OPTIONS, POPUP, LINKEDIN, FRAME, OFF):
        assert "ok   " + line in proc.stdout, line
    assert "run_tracking_set_sender: all pass (8 checks)" in proc.stdout


@needs_node
def test_the_old_tab_check_fails_the_options_page_case(tmp_path):
    proc = _run(_planted(tmp_path, "if (sender && sender.tab) {"))
    assert proc.returncode != 0, proc.stdout
    assert "FAIL " + OPTIONS in proc.stdout
    assert "ok   " + POPUP in proc.stdout


@needs_node
def test_a_check_that_lets_every_sender_through_fails_the_content_script_cases(tmp_path):
    proc = _run(_planted(tmp_path, "if (false) {"))
    assert proc.returncode != 0, proc.stdout
    assert "ok   " + OPTIONS in proc.stdout
    for line in (LINKEDIN, FRAME, OFF):
        assert "FAIL " + line in proc.stdout, line


@needs_node
def test_refusing_only_a_tab_lets_a_web_frame_outside_any_tab_through(tmp_path):
    proc = _run(_planted(tmp_path, "if (sender && sender.tab && !ynSenderIsExtensionPage(sender)) {"))
    assert proc.returncode != 0, proc.stdout
    assert "ok   " + OPTIONS in proc.stdout
    assert "ok   " + LINKEDIN in proc.stdout
    assert "FAIL " + FRAME in proc.stdout

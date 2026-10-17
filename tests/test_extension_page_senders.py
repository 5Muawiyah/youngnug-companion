"""The options page's messages are answered the same in a tab as without one.

Chrome opens the options page (manifest options_page) in a tab, so every
message it sends carries sender.tab, as a content script's does. A worker
handler that refused tab senders refused the options page itself: TRACKING_SET
did from 0.20.0, and no test saw it because every harness handed the worker a
sender with no tab. run_ext_page_senders.mjs reads the messages off the
scripts options.html loads and requires the worker's answer to each to be the
same for the options page in a tab as for the popup.

The guard is seen refusing two plants in a copy of the built worker: the old
sender.tab check put back on TRACKING_SET, and a tab refusal added to one of the
read-notice messages the options page also sends.
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
RUNNER = ROOT / "tests" / "ext_fixtures" / "run_ext_page_senders.mjs"

needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")


def _run(ext_dir: Path | None = None) -> subprocess.CompletedProcess:
    env = dict(os.environ)
    if ext_dir is not None:
        env["YN_EXT_DIR"] = str(ext_dir)
    return subprocess.run(
        ["node", str(RUNNER)], capture_output=True, text=True, cwd=str(ROOT), timeout=180, env=env
    )


def _planted(tmp_path: Path, old: str, new: str) -> Path:
    scratch = tmp_path / "extension"
    shutil.copytree(EXT, scratch)
    worker = scratch / "background.js"
    text = worker.read_text(encoding="utf-8")
    assert text.count(old) == 1, f"the plant's anchor is not in the built worker once: {old!r}"
    worker.write_text(text.replace(old, new), encoding="utf-8", newline="\n")
    return scratch


@needs_node
def test_every_message_the_options_page_sends_is_answered_the_same_in_a_tab():
    proc = _run()
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "FAIL" not in proc.stdout
    assert "and sends TRACKING_SET, YN_READ_NOTICES, YN_READ_NOTICE_SEEN, YN_READ_UNDO" in proc.stdout
    assert "ok   TRACKING_SET: the options page in a tab gets the answer the popup gets" in proc.stdout


@needs_node
def test_the_old_tab_check_on_tracking_set_is_refused(tmp_path):
    scratch = _planted(tmp_path, "if (!ynSenderIsExtensionPage(sender)) {", "if (sender && sender.tab) {")
    proc = _run(scratch)
    assert proc.returncode != 0, proc.stdout
    assert "FAIL TRACKING_SET: the options page in a tab gets the answer the popup gets" in proc.stdout


@needs_node
def test_a_tab_refusal_on_a_read_message_is_refused(tmp_path):
    scratch = _planted(
        tmp_path,
        'case "YN_READ_NOTICES":',
        'case "YN_READ_NOTICES":\n        if (arguments[1] && arguments[1].tab) return { ok: false, error: "refused in a tab" };',
    )
    proc = _run(scratch)
    assert proc.returncode != 0, proc.stdout
    assert "FAIL YN_READ_NOTICES: the options page in a tab gets the answer the popup gets" in proc.stdout
    assert "ok   TRACKING_SET: the options page in a tab gets the answer the popup gets" in proc.stdout

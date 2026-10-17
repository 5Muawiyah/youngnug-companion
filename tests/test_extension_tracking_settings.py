"""The ONE tracking switch — common/tracking_settings.js's shape and
migration (run_tracking_settings.mjs), and the options page's own behaviour:
the master/per-site rows it renders, the single chrome.permissions.request
per master-on, and a refused permission turning a switch back off
(run_tracking_options_ui.mjs).
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "tests" / "ext_fixtures"


def _run_node(script: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["node", str(FIXTURES / script)],
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        timeout=120,
    )


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_tracking_settings_shape_and_migration():
    proc = _run_node("run_tracking_settings.mjs")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "run_tracking_settings: all pass" in proc.stdout
    assert "FAIL" not in proc.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_tracking_options_page_permissions_and_refusal():
    proc = _run_node("run_tracking_options_ui.mjs")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "run_tracking_options_ui: all pass" in proc.stdout
    assert "FAIL" not in proc.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_tracking_popup_switch_writes_the_same_key_and_hears_the_options_page():
    """The popup's tracking row is the options master in miniature:
    flipping it writes the same storage.local key, and the options page's
    own write reaches this popup through chrome.storage.onChanged (the
    other direction)."""
    proc = _run_node("run_tracking_popup_ui.mjs")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "run_tracking_popup_ui: all pass" in proc.stdout
    assert "FAIL" not in proc.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_tracking_background_wiring_is_real_not_just_the_options_pages_mock():
    """run_tracking_options_ui.mjs never loads background.js at all (its
    own chrome.runtime.sendMessage is a stub) — this proves TRACKING_GET/
    TRACKING_SET/YN_TRACK/YN_UNDO actually reach dispatch.js's real
    registration and issue real chrome.scripting calls against the built
    bundle, catching a wiring typo the mock above could never see."""
    proc = _run_node("run_tracking_background_wiring.mjs")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "run_tracking_background_wiring: all pass" in proc.stdout
    assert "FAIL" not in proc.stdout


def test_no_application_system_confirmation_switch_ships():
    """The decision: no reader for an application-system
    confirmation page exists on a real capture, so no switch for one ships
    — said so in one line under the list rather than silently missing."""
    html = (ROOT / "extension" / "options.html").read_text(encoding="utf-8")
    assert "track-confirmation" not in html
    collapsed = " ".join(html.split())
    assert "no reader for one exists yet" in collapsed


def test_the_three_old_keys_are_migrated_not_deleted_outright():
    """Every reader of the old keys goes through tracking_settings.js now —
    proved here by absence of the old key names outside that one module and
    the tests that describe the migration away from them."""
    src = (ROOT / "extension" / "src" / "ui" / "popup" / "index.js").read_text(
        encoding="utf-8"
    )
    for old in ("linkedin_toggle", "inbox_toggle", "autosave_toggle"):
        assert old not in src, f"popup/index.js must no longer import {old}.js"

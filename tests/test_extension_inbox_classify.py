"""The deterministic inbox classifier (extension/inbox/classify.js).

The actual classifying is done by tests/ext_fixtures/run_inbox_pure.mjs,
which runs the SHIPPED file under Node's `vm` (no jsdom needed — this
module touches no DOM) and prints its verdicts as JSON; this test re-runs
it and checks the real trap fixtures, plus the
duplicate-signal-set guard adapted from
tests/test_extension_assessment_classify.py's own check.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
RUN_SCRIPT = ROOT / "tests" / "ext_fixtures" / "run_inbox_pure.mjs"
CLASSIFY_JS = ROOT / "extension" / "inbox" / "classify.js"

# One row per trap — the names double as the fixture keys
# run_inbox_pure.mjs prints, so a renamed/removed fixture fails loudly here
# rather than silently dropping a case.
EXPECTED = {
    "completion_ack_not_invite": "other",
    "feedback_report_after_assessment": "other",
    "congrats_on_applying_not_offer": "application_received",
    "successful_to_assessment_not_offer": "assessment_invite",
    "profile_purge_not_rejection": "other",
    "screening_mismatch_not_rejection": "other",
    "reminder_open_assessment": "assessment_invite",
    "application_started_is_other": "other",
    "genuine_interview_invite": "interview_invite",
    "genuine_offer": "offer",
    "genuine_rejection": "rejection",
    "genuine_application_received": "application_received",
}


def _run_node() -> dict:
    assert CLASSIFY_JS.is_file(), "extension/inbox/classify.js is missing"
    proc = subprocess.run(
        ["node", str(RUN_SCRIPT)],
        capture_output=True,
        encoding="utf-8",
        cwd=str(ROOT),
        timeout=60,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    return json.loads(proc.stdout.strip().splitlines()[-1])


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_every_named_trap_lands_on_its_correct_class():
    data = _run_node()
    fixtures = data["classify"]["fixtures"]
    assert set(fixtures) == set(EXPECTED), (
        "the fixture set in run_inbox_pure.mjs no longer matches this test's own list"
    )
    wrong = {
        name: (row["actual"], EXPECTED[name])
        for name, row in fixtures.items()
        if row["actual"] != EXPECTED[name]
    }
    assert not wrong, f"trap(s) landed on the wrong class (actual, expected): {wrong}"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_no_two_classes_share_an_identical_signal_set():
    """Adapted from test_extension_assessment_classify.py's own check:
    ynInboxSignals("") lists the full signal table (every hit false), and
    no two classes may be defined by the identical set of (name, weight)
    pairs — a built-in tie that the threshold would always refuse."""
    data = _run_node()
    rows = data["classify"]["allSignals"]
    assert len(rows) >= 15
    by_class: dict[str, set[tuple[str, int]]] = {}
    for row in rows:
        by_class.setdefault(row["class"], set()).add((row["name"], row["weight"]))
    classes = sorted(by_class)
    pairs = [
        (a, b)
        for i, a in enumerate(classes)
        for b in classes[i + 1 :]
        if by_class[a] and by_class[a] == by_class[b]
    ]
    assert not pairs, f"classes defined by identical signal sets (a built-in tie): {pairs}"


def test_duplicate_checker_refuses_a_planted_duplicate():
    """The checker function itself, proved directly (no node needed): two
    classes given the identical two-signal set must be named."""

    def pairs_with_identical_signals(rows):
        by_class: dict[str, set] = {}
        for row in rows:
            by_class.setdefault(row["class"], set()).add((row["name"], row["weight"]))
        classes = sorted(by_class)
        return [
            (a, b)
            for i, a in enumerate(classes)
            for b in classes[i + 1 :]
            if by_class[a] and by_class[a] == by_class[b]
        ]

    twin_signals = [
        {"name": "we regret", "class": "rejection", "weight": 4},
        {"name": "we regret", "class": "offer", "weight": 4},
        {"name": "unrelated", "class": "other_class", "weight": 1},
    ]
    assert pairs_with_identical_signals(twin_signals) == [("offer", "rejection")]


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_threshold_is_a_named_constant_matched_in_signals_md():
    data = _run_node()
    threshold = data["classify"]["threshold"]
    text = (ROOT / "extension" / "src" / "inbox" / "SIGNALS.md").read_text(encoding="utf-8")
    assert f"YN_INBOX_THRESHOLD = {threshold}" in text

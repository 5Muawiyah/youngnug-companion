"""The inbox classifier's added signals, each with a message that must fire it
and a trap that must not read as its class, plus whole messages in the shapes
real mail takes (tests/ext_fixtures/inbox_signal_fixtures.json).

tests/ext_fixtures/run_inbox_classify_signals.mjs runs the shipped classifier
under Node's vm and prints the results as one JSON line. A guard is done when it
has been seen refusing something put in, so the last tests plant a signal
that fires on a trap, and take the conditional-clause and negation guards out,
and require the fixtures to notice."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
RUNNER = ROOT / "tests" / "ext_fixtures" / "run_inbox_classify_signals.mjs"
CLASSIFY_JS = ROOT / "extension" / "inbox" / "classify.js"

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")

# Every signal added or widened since the table was first measured on a real
# inbox. Each must exist in the table and have a fires fixture and a trap.
ADDED_OR_WIDENED = [
    "we have received your application",
    "thank you for applying",
    "thank you for your interest in",
    "application successfully submitted",
    "your application was sent",
    "application confirmation heading",
    "you have applied",
    "your application is being reviewed",
    "we will be in touch",
    "invited to complete an assessment",
    "please complete the following assessment",
    "online assessment / test link",
    "next step is an assessment",
    "assessment link or login",
    "assessment deadline",
    "invited to an assessment centre",
    "schedule an interview",
    "invite you to interview",
    "scheduled a call with you",
    "your interview is confirmed",
    "interview confirmation or details",
    "like to speak with you",
    "first or final round interview",
    "start a video interview",
    "offer you the position",
    "application was unsuccessful",
    "not taking your application further",
    "unable to offer you",
    "not shortlisted or selected",
    "progressing with other candidates",
    "unfortunately about the application",
    "the vacancy has been filled",
]


def _run(source: Path | None = None) -> dict:
    env = dict(os.environ)
    if source is not None:
        env["YN_CLASSIFY_SOURCE"] = str(source)
    proc = subprocess.run(
        ["node", str(RUNNER)],
        capture_output=True,
        encoding="utf-8",
        cwd=str(ROOT),
        env=env,
        timeout=120,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    return json.loads(proc.stdout.strip().splitlines()[-1])


def _failures(data: dict) -> list[str]:
    bad = []
    for s in data["signals"]:
        if not s["known"]:
            bad.append(f"signal {s['signal']!r} is not in the table")
        if not s["firesOk"]:
            bad.append(f"signal {s['signal']!r} did not fire on its fixture ({s['firesClass']})")
        if not s["trapOk"]:
            bad.append(
                f"trap for {s['signal']!r} read as {s['trapClass']}, expected {s['trapExpected']}"
            )
    for s in data["scenarios"]:
        if s["expect"] != s["actual"]:
            bad.append(f"scenario {s['name']!r} read as {s['actual']}, expected {s['expect']}")
    return bad


def test_every_added_signal_fires_on_its_fixture_and_holds_off_its_trap():
    assert _failures(_run()) == []


def test_every_added_signal_is_in_the_table_and_has_a_fixture_and_a_trap():
    data = _run()
    in_table = {r["name"] for r in data["table"]}
    covered = {s["signal"] for s in data["signals"]}
    assert set(ADDED_OR_WIDENED) <= in_table
    assert set(ADDED_OR_WIDENED) <= covered, sorted(set(ADDED_OR_WIDENED) - covered)


def test_the_threshold_is_unchanged_until_a_measurement_moves_it():
    assert _run()["threshold"] == 3


def test_a_conditional_acknowledgement_does_not_read_as_the_later_stage():
    data = _run()
    by_name = {s["name"]: s for s in data["scenarios"]}
    for name in (
        "acknowledgement that promises an interview only if shortlisted",
        "acknowledgement naming an assessment for shortlisted candidates",
        "acknowledgement that only some are contacted",
        "acknowledgement that mentions being unsuccessful in the future",
    ):
        assert by_name[name]["actual"] == "application_received", name
    assert "invite you to interview" in by_name[
        "acknowledgement that promises an interview only if shortlisted"
    ]["suppressed"]


def _planted(tmp_path: Path, old: str, new: str) -> Path:
    text = CLASSIFY_JS.read_text(encoding="utf-8")
    assert old in text, f"the shipped classifier no longer contains the text this plant edits: {old!r}"
    out = tmp_path / "classify_planted.js"
    out.write_text(text.replace(old, new, 1), encoding="utf-8")
    return out


def test_a_planted_signal_that_fires_on_a_trap_is_noticed(tmp_path):
    # A rejection signal that fires on any mention of a delivery: the trap
    # "Unfortunately, your delivery is delayed." must now read as a rejection.
    plant = _planted(
        tmp_path,
        '{ name: "offer you the position"',
        '{ name: "seeded", class: RJ, weight: 4, re: /delivery/ },\n  { name: "offer you the position"',
    )
    bad = _failures(_run(plant))
    assert any("unfortunately about the application" in b for b in bad), bad


def test_taking_the_conditional_guard_out_is_noticed(tmp_path):
    plant = _planted(
        tmp_path,
        "if (YN_INBOX_HYPOTHETICAL.some((h) => h.test(clause))) continue;",
        "",
    )
    bad = _failures(_run(plant))
    assert any(b.startswith("trap for 'invite you to interview'") for b in bad), bad
    assert any("acknowledgement naming an assessment for shortlisted candidates" in b for b in bad), bad


def test_taking_the_negation_guard_out_is_noticed(tmp_path):
    plant = _planted(
        tmp_path,
        "if (row.class !== RJ && YN_INBOX_NEGATED.test(before.slice(-40))) continue;",
        "",
    )
    bad = _failures(_run(plant))
    assert any(b.startswith("trap for 'schedule an interview'") for b in bad), bad

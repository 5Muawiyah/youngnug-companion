"""The network guarantee, end to end: only the verdict leaves the browser.

tests/ext_fixtures/run_inbox_verdict_payload.mjs wires the SHIPPED
gmail_entry.js pipeline to the SHIPPED background handler with a fake
chrome, fetch and document. A unique marker sits in the fixture message's
subject and body; the outgoing request body, the session storage and the
fake server's log must never contain it. Before this pin every inbox test
passed even when `evidence.subject` leaked the subject line.

The worker allowlists a verdict's evidence (msg_inbox.js, ynInboxCleanEvidence):
sender_domain, message_date, class, reason_code, date and date_kind, each kept
only when it fits its shape, and nothing else. The harness hands the handler a
subject or body sentence in each allowed key and extra keys, and clicks the
built overlay's own Apply; the Gmail reader sends its message date as the ISO
day, as the sync entry does, so the time of day never leaves."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
RUN_SCRIPT = ROOT / "tests" / "ext_fixtures" / "run_inbox_verdict_payload.mjs"
MARKER = "ZQMARKER_UNIQUE_PHRASE_9f31c7"


def _run_node() -> tuple[int, dict, str]:
    proc = subprocess.run(
        ["node", str(RUN_SCRIPT)],
        capture_output=True,
        encoding="utf-8",
        cwd=str(ROOT),
        timeout=60,
    )
    lines = [ln for ln in proc.stdout.strip().splitlines() if ln.strip()]
    report = json.loads(lines[-1]) if lines else {}
    return proc.returncode, report, proc.stdout + proc.stderr


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_only_the_verdict_leaves_the_browser():
    code, report, out = _run_node()
    assert "error" not in report, out
    assert report["fetchCallCount"] >= 1, out
    assert all("/stage/observed" in u for u in report["fetchUrls"]), out
    assert report["fetchBodyContainsPhrase"] is False, out
    assert report["storageContainsPhrase"] is False, out
    assert report["serverLogContainsPhrase"] is False, out
    assert code == 0, out
    body = json.loads(report["fetchBodies"][0])
    assert set(body) == {"actor", "to_stage", "reason", "evidence"}, body
    assert set(body["evidence"]) <= {"sender_domain", "message_date", "class", "reason_code"}, body
    assert MARKER not in json.dumps(body)


def test_the_marker_would_be_caught_if_planted():
    """The harness's own teeth: the marker it looks for is the one the
    fixture carries, so a leak that copies the subject into its evidence field
    cannot pass unnoticed."""
    src = RUN_SCRIPT.read_text(encoding="utf-8")
    assert src.count(MARKER) == 1
    assert src.count("${UNIQUE}") >= 2  # the subject and the body both carry it
    assert "fetchBodyContainsPhrase" in src and "serverLogContainsPhrase" in src


# The verdict's six facts, each in the shape a reader sends it.
VALID = {
    "sender_domain": "acme.example",
    "message_date": "2026-09-25",
    "class": "interview_invite",
    "reason_code": "employer_own_domain",
    "date": "2026-10-20T10:00:00+01:00",
    "date_kind": "interview",
}


@pytest.fixture(scope="module")
def report() -> dict:
    if shutil.which("node") is None:
        pytest.skip("node is not installed")
    _code, rep, out = _run_node()
    assert "error" not in rep, out
    return rep


def test_gmail_sends_the_message_date_as_the_iso_day_and_the_worker_posts_the_verdict_whole(report):
    # The fixture's date line is Gmail's own "25 Sep 2026, 09:00": the reader sends its day, never the time.
    gmail = report["gmail"]
    assert [e["message_date"] for e in gmail["sent"]] == ["2026-09-25"], gmail
    assert gmail["posted"] == [
        {
            "sender_domain": "acme.example",
            "message_date": "2026-09-25",
            "class": "application_received",
            "reason_code": "employer_own_domain",
        }
    ], gmail


def test_a_verdict_whose_six_facts_fit_their_shapes_posts_whole(report):
    assert report["worker"]["valid"] == VALID
    assert report["worker"]["dayOnly"] == {**VALID, "date": "2026-10-20"}


@pytest.mark.parametrize("key", list(VALID))
def test_a_subject_or_body_sentence_in_an_allowed_key_is_dropped_before_the_post(report, key):
    cases = [c for c in report["worker"]["sentences"] if c["key"] == key]
    assert [c["kind"] for c in cases] == ["subject", "body"], cases
    for case in cases:
        assert case["posted"] == {k: v for k, v in VALID.items() if k != key}, case
        assert MARKER not in json.dumps(case["posted"]), case


@pytest.mark.parametrize("key", ["class", "reason_code", "date_kind"])
def test_a_value_off_its_list_is_dropped_even_in_the_lists_own_shape(report, key):
    # "recruiter_phone_screen" fits a lower-case-and-underscores pattern but is on no list, and the listed value
    # upper-cased, padded, extended or cut short is not the listed value: only an exact list check keeps each out.
    cases = [c for c in report["worker"]["offList"] if c["key"] == key]
    listed = VALID[key]
    assert [c["probe"] for c in cases] == [
        "recruiter_phone_screen", listed.upper(), f" {listed} ", f"{listed}_extra", listed[1:]
    ], cases
    for case in cases:
        assert case["posted"] == {k: v for k, v in VALID.items() if k != key}, case


def test_an_extra_key_is_dropped_before_the_post(report):
    assert report["worker"]["extra"] == VALID


def test_the_overlays_empty_values_are_dropped_and_the_rest_of_its_verdict_posts(report):
    overlay = report["overlay"]
    assert overlay["buttons"] == 2, overlay
    # what the card sends: message_date always empty, and sender_domain empty on a row with no rule
    assert [(e["sender_domain"], e["message_date"]) for e in overlay["sent"]] == [("acme.example", ""), ("", "")], overlay
    assert overlay["posted"] == [
        {
            "sender_domain": "acme.example",
            "class": "interview_invite",
            "reason_code": "name_only",
            "date": "2026-10-20T10:00:00+01:00",
            "date_kind": "interview",
        },
        {"class": "assessment_invite", "reason_code": "name_only"},
    ], overlay


def test_the_workers_lists_are_the_sources_own():
    """The worker restates three lists (the harnesses run msg_inbox.js alone, so it imports nothing): each is held
    to what it restates, the server's classes and date kinds by import, the rule's reason codes from its doc comment."""
    APPLICATION_DATE_KINDS = pytest.importorskip("webapp.models", reason="the server's own lists live in the private platform").APPLICATION_DATE_KINDS
    EMAIL_OUTCOMES = pytest.importorskip("webapp.sync_match", reason="the server's own lists live in the private platform").EMAIL_OUTCOMES

    src = (ROOT / "extension" / "src" / "ui" / "background" / "msg_inbox.js").read_text(encoding="utf-8")

    def listed(name: str) -> set[str]:
        block = re.search(r"const " + name + r" = \[(.*?)\];", src, re.S)
        assert block, f"msg_inbox.js has no list named {name}"
        return set(re.findall(r'"([a-z_]+)"', block.group(1)))

    rule = (ROOT / "extension" / "src" / "inbox" / "sender_rule" / "index.js").read_text(encoding="utf-8")
    codes = re.search(r"reasonCode is one of:(.*?)the short", rule, re.S)
    assert codes, "the shared rule no longer lists its reason codes in its doc comment"
    assert listed("YN_INBOX_EVIDENCE_CLASSES") == set(EMAIL_OUTCOMES)
    assert listed("YN_INBOX_EVIDENCE_DATE_KINDS") == set(APPLICATION_DATE_KINDS)
    assert listed("YN_INBOX_EVIDENCE_REASON_CODES") == set(re.findall(r'"([a-z_]+)"', codes.group(1)))

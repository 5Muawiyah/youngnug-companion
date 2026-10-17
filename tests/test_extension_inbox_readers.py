"""The Gmail reader (extension/inbox/gmail_reader.js) and the
Outlook reader's honest unverified-structure stub
(extension/inbox/outlook_reader.js).

The Gmail read is proved by tests/ext_fixtures/run_inbox_gmail_reader.mjs,
which builds a fixture tree shaped like the real opened-message skeleton
that was captured (extension/inbox's own header cites the capture;
this test never copies the captured file itself) using a hand-rolled DOM
stub (tests/ext_fixtures/inbox/fakedom.mjs — no jsdom dependency) and runs
the SHIPPED gmail_reader.js against it, instrumented so every element any
selector call returned is recorded — which is what proves the list rows
were never read, not merely that the output happens not to mention them.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
RUN_SCRIPT = ROOT / "tests" / "ext_fixtures" / "run_inbox_gmail_reader.mjs"
GMAIL_READER_JS = ROOT / "extension" / "inbox" / "gmail_reader.js"
OUTLOOK_READER_JS = ROOT / "extension" / "inbox" / "outlook_reader.js"


def _run_node() -> dict:
    assert GMAIL_READER_JS.is_file(), "extension/inbox/gmail_reader.js is missing"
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
def test_reads_the_open_message_sender_date_subject_and_body():
    r1 = _run_node()["r1"]
    assert r1["senderAddress"] == "us.greenhouse-mail.io"
    assert r1["senderDomain"] == "us.greenhouse-mail.io"
    assert r1["messageDate"] == "24 Sep 2026, 10:03"
    assert "Acme Ltd" in r1["subject"]
    assert "received your application" in r1["body"]


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_never_reads_the_list_rows_behind_the_open_message():
    """A decoy tr.zA row carries a unique marker in its text; this asserts
    that marker never appeared among any DOM call's RETURNED elements
    during the whole read — proof the reader's own selectors never select
    the list, not just that its output happens not to mention it."""
    r1 = _run_node()["r1"]
    assert r1["listRowsNeverTouched"] is True
    assert r1["totalCalls"] > 0  # the instrumentation actually recorded calls


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_a_warning_banner_stops_the_reader_before_anything_is_read():
    r2 = _run_node()["r2"]
    assert r2["senderRead"] is None


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_phase_two_refuses_a_stale_sender_read():
    """The message changed under the reader (a different one is now open,
    or the sender-read node no longer matches) between phase 1 and phase
    2 — the body/subject read must refuse rather than mix one message's
    sender with a different message's content."""
    r3 = _run_node()["r3"]
    assert r3["content"] is None


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_no_open_message_reads_nothing():
    r4 = _run_node()["r4"]
    assert r4["senderRead"] is None


def test_outlook_reader_is_honestly_stubbed_unverified():
    """The escape hatch: Outlook's structure is not verified against
    documentation, so the reader must never guess — it always refuses,
    with a reasonCode that says why."""
    text = OUTLOOK_READER_JS.read_text(encoding="utf-8")
    assert "YN_OUTLOOK_STRUCTURE_UNVERIFIED = true" in text
    assert "outlook_structure_unverified" in text
    # each public read must test that flag before it reaches the reader that
    # touches the DOM; the reader now exists, so the proof is the order inside
    # each gate function (tests/test_outlook_reader.py proves nothing is looked
    # at while the flag is true)
    for gate, reader in (
        ("ynOutlookReadOpenMessage", "ynOutlookReadOpenMessageNow"),
        ("ynOutlookReadSender", "ynOutlookReadSenderNow"),
        ("ynOutlookReadSubjectAndBody", "ynOutlookReadSubjectAndBodyNow"),
    ):
        body = text.split(f"function {gate}(", 1)[1].split("\n  }\n", 1)[0]
        assert body.index("YN_OUTLOOK_STRUCTURE_UNVERIFIED") < body.index(reader), gate

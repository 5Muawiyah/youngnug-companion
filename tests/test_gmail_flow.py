"""The Gmail script end to end through the real built worker.

tests/ext_fixtures/run_inbox_gmail_flow.mjs opens a jsdom page shaped like an
opened Gmail message, loads the built inbox scripts in the order the worker
registers them, and sends every chrome.runtime message into the real built
background.js; only the server is a stub, answering in the shapes the real route
does (a server test replays the payloads recorded here
against the real routes). Each scenario gives the requests the worker made, the
card as the student sees it and what a click on its Undo or Add did.

A guard is done when it has been seen refusing something put in, so the last
tests copy the built tree, take a guard out of the copy and require the
scenarios to notice. The accept path (Add to tracker?) posts the entry again
with `confirmed: true`, which the worker passes on (true only); a copy with that
line taken out shows the honest failure instead."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
RUNNER = ROOT / "tests" / "ext_fixtures" / "run_inbox_gmail_flow.mjs"
EXT = ROOT / "extension"

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")

# Section 4 of the contract: what an email entry may carry, and nothing else.
ENTRY_KEYS = {
    "employer", "title", "message_date", "sender_domain", "klass",
    "site", "site_job_id", "stage_date", "stage_kind",
}
REQUIRED_KEYS = {"employer", "title", "message_date", "sender_domain", "klass"}


def _run(ext: Path | None = None) -> dict[str, dict]:
    env = dict(os.environ)
    if ext is not None:
        env["YN_EXT_DIR"] = str(ext)
    proc = subprocess.run(
        ["node", str(RUNNER)], capture_output=True, encoding="utf-8", cwd=str(ROOT), env=env, timeout=240
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    data = json.loads(proc.stdout.strip().splitlines()[-1])
    return {r["name"]: r for r in data["results"]}


@pytest.fixture(scope="module")
def flow() -> dict[str, dict]:
    return _run()


def _copy(tmp_path: Path, name: str) -> Path:
    out = tmp_path / name
    shutil.copytree(EXT, out, ignore=shutil.ignore_patterns("src", "icons"))
    return out


def _patch(path: Path, old: str, new: str) -> None:
    text = path.read_text(encoding="utf-8")
    assert old in text, f"{path.name} no longer contains the text this plant edits: {old!r}"
    path.write_text(text.replace(old, new, 1), encoding="utf-8")


def _by(flow: dict[str, dict], start: str) -> dict:
    hits = [r for n, r in flow.items() if n.startswith(start)]
    assert len(hits) == 1, f"{len(hits)} scenarios start with {start!r}, expected one"
    return hits[0]


def _after(flow: dict[str, dict], start: str) -> dict:
    """What a click did in the scenario, or a failure that names the scenario when nothing could be clicked."""
    r = _by(flow, start)
    assert r.get("afterClick") is not None, f"{r['name']!r}: {r.get('problem') or 'it was never clicked'}"
    return r["afterClick"]


def _entry(r: dict) -> dict:
    assert len(r["syncMessages"]) == 1, f"{r['name']!r}: {len(r['syncMessages'])} sync messages, expected one"
    (msg,) = r["syncMessages"]
    assert msg["origin"] == "email" and len(msg["entries"]) == 1
    return msg["entries"][0]


def test_every_scenario_ran_to_its_end_and_found_what_it_clicks(flow):
    # A scenario that cannot run to its end (no card was painted, so nothing to click) is recorded by the runner
    # under its name and the run goes on; this is the test that names each one.
    problems = [f"{name}: {r['problem']}" for name, r in flow.items() if r.get("problem")]
    assert problems == [], "scenarios that could not run to their end: " + "; ".join(problems)


def test_an_unknown_confirmation_is_added_through_the_one_sync_message(flow):
    r = _by(flow, "a LinkedIn confirmation for an application nobody holds")
    assert r["sentTypes"] == ["INBOX_GET_APPS", "YN_SYNC"]
    assert _entry(r) == {
        "employer": "Northfield Analytics Ltd",
        "title": "Junior Data Analyst",
        "message_date": "2026-10-12",
        "sender_domain": "linkedin.com",
        "klass": "application_received",
        "site": "linkedin",
        "site_job_id": "3900000001",
    }
    (row,) = r["cardBefore"]
    assert (row["kind"], row["label"], row["value"]) == ("added", "Northfield Analytics Ltd", "added at Applied")
    assert [b["text"] for b in row["buttons"]] == ["Undo"]


LEAKS = ("View your application", "trackingId", "refId", "http", "LIST_ROW_SECRET", "Hello Sam", "Good luck")


def _payload_problems(flow: dict[str, dict]) -> list[str]:
    bad = []
    for name, r in flow.items():
        for msg in r["syncMessages"]:
            for entry in msg["entries"]:
                extra = set(entry) - ENTRY_KEYS
                if extra:
                    bad.append(f"{name}: keys outside the contract {sorted(extra)}")
                if not REQUIRED_KEYS <= set(entry):
                    bad.append(f"{name}: a required key is missing")
        wire = json.dumps([c["body"] for c in r["serverCalls"] if c["path"].endswith("/sync")])
        bad.extend(f"{name}: {leak!r} is on the wire" for leak in LEAKS if leak in wire)
    return bad


def test_every_payload_carries_exactly_the_contracts_keys_and_no_text_or_link(flow):
    assert _payload_problems(flow) == []
    assert sum(len(m["entries"]) for r in flow.values() for m in r["syncMessages"]) >= 8


def test_a_job_id_travels_without_its_link_through_googles_redirect(flow):
    entry = _entry(_by(flow, "an Indeed confirmation carries the site"))
    assert (entry["site"], entry["site_job_id"]) == ("indeed", "0a1b2c3d4e5f6071")
    assert entry["employer"] == "Harbourlight Foods" and entry["title"] == "Graduate Marketing Executive"


def test_undo_takes_the_add_back_by_its_token_and_greys_the_row(flow):
    after = _after(flow, "a LinkedIn confirmation for an application nobody holds")
    assert [(c["path"], c["body"]) for c in after["serverCalls"]] == [
        ("/api/applications/sync/undo", {"tokens": ["tok-add-1"]})
    ]
    (row,) = after["cardAfter"]
    assert row["undone"] is True and row["value"] == "Undone." and row["buttons"][0]["disabled"] is True


@pytest.mark.parametrize("start", ["an Undo whose call does not answer", "an Undo the server does not know"])
def test_an_undo_that_does_not_land_says_so_and_stays_offered(flow, start):
    (row,) = _after(flow, start)["cardAfter"]
    assert row["value"] == "Could not undo."
    assert row["undone"] is False and row["buttons"][0]["disabled"] is False


def test_a_suggestion_card_asks_add_to_tracker_and_posts_nothing_until_asked(flow):
    # The pair the real route gives: a rejection from a listed platform for an application the tracker lacks.
    r = _by(flow, "a rejection for an application nobody holds")
    (row,) = r["cardBefore"]
    assert (row["kind"], row["value"], [b["text"] for b in row["buttons"]]) == ("add-suggestion", "Add to tracker?", ["Add"])
    assert len(r["syncMessages"]) == 1  # the first read; the accept is the second call, after the click


def test_the_defensive_untrusted_sender_answer_still_asks_add_to_tracker(flow):
    # Not a path a student takes: the script posts only for a sender on its own list, a test keeps the route's list
    # equal to it, so the route does not answer untrusted_sender for such a sender. This is the card if they drifted;
    # the route's own answer is tested at the route, in the server's own tests.
    r = _by(flow, "defensive branch: an untrusted_sender answer")
    (row,) = r["cardBefore"]
    assert (row["kind"], row["value"], [b["text"] for b in row["buttons"]]) == ("add-suggestion", "Add to tracker?", ["Add"])
    assert len(r["syncMessages"]) == 1


def test_a_rejection_for_an_unknown_application_is_a_suggestion_to_add(flow):
    r = _by(flow, "a rejection for an application nobody holds")
    assert _entry(r)["klass"] == "rejection"
    (row,) = r["cardBefore"]
    assert row["kind"] == "add-suggestion" and row["label"] == "Fenwick Logistics"


# The two suggestions the route gives that an Add can never satisfy, even asked again confirmed: with two
# matching applications it answers before it reaches the add, and with the job already held the add finds it taken.
NOTE_LINES = {
    "already_tracked": "Already in your tracker.",
    "two_candidates": "Two applications match. Pick one in your tracker.",
}
NOTE_SCENARIOS = [
    ("a job the server finds already tracked", "already_tracked"),
    ("two applications that match", "two_candidates"),
]


@pytest.mark.parametrize("start, reason", NOTE_SCENARIOS)
def test_an_answer_an_add_cannot_satisfy_gives_a_line_with_no_add_and_no_second_call(flow, start, reason):
    r = _by(flow, start)
    assert r["sentTypes"] == ["INBOX_GET_APPS", "YN_SYNC"]  # the one read, and nothing sent after it
    assert len(r["syncMessages"]) == 1 and r["verdictMessages"] == []
    (row,) = r["cardBefore"]
    assert (row["kind"], row["label"], row["value"], row["reason"]) == (
        "note", "Northfield Analytics Ltd", NOTE_LINES[reason], "Junior Data Analyst",
    )
    assert row["buttons"] == [], "an Add that can never land is not offered"
    assert len(row["value"].split()) <= 25 and chr(0x2014) not in row["value"]


def test_sending_both_answers_to_the_add_card_is_noticed(tmp_path):
    tree = _copy(tmp_path, "plant_notes")
    _patch(
        tree / "inbox" / "gmail_entry.js",
        'var YN_INBOX_NOTE_REASONS = ["already_tracked", "two_candidates"];',
        "var YN_INBOX_NOTE_REASONS = [];",
    )
    flow = _run(tree)
    for start, _reason in NOTE_SCENARIOS:
        (row,) = _by(flow, start)["cardBefore"]
        # the plant offers the Add the real file withholds
        assert (row["kind"], [b["text"] for b in row["buttons"]]) == ("add-suggestion", ["Add"])


def test_a_duplicate_or_a_suppressed_add_paints_nothing(flow):
    assert _by(flow, "a duplicate the server matches")["cardBefore"] == []
    assert _by(flow, "a suppressed add")["cardBefore"] == []


def test_the_same_message_is_read_once(flow):
    r = _by(flow, "the same message on the next poll")
    assert r["sentTypes"].count("YN_SYNC") == 1


def test_a_stated_date_rides_the_sync_entry_and_the_card_names_it(flow):
    r = _by(flow, "an interview invitation names its date and time")
    entry = _entry(r)
    assert entry["stage_date"] == "2026-10-20T10:00:00+01:00" and entry["stage_kind"] == "interview"
    assert r["cardBefore"][0]["date"] == "Interview 20 Oct 2026, 10:00"


def test_a_known_application_moves_by_the_verdict_route_with_the_date_and_never_the_sync(flow):
    r = _by(flow, "a known application is moved by the verdict route")
    assert r["syncMessages"] == []
    (verdict,) = r["verdictMessages"]
    assert verdict["toStage"] == "Interview"
    assert verdict["evidence"]["date"] == "2026-10-20T10:00:00+01:00" and verdict["evidence"]["date_kind"] == "interview"
    assert r["cardBefore"][0]["date"] == "Interview 20 Oct 2026, 10:00"


def test_the_built_worker_posts_the_verdict_with_the_iso_day_and_the_stated_time(flow):
    # What leaves the browser is what the worker posts, not what the reader hands it: the message's own day (ISO,
    # never Gmail's "Thu, 8 Oct 2026, 10:03"), the stated date with its London time, and nothing else.
    r = _by(flow, "a known application is moved by the verdict route")
    (call,) = [c for c in r["serverCalls"] if c["path"].endswith("/stage/observed")]
    assert call["body"]["evidence"] == {
        "sender_domain": "greenhouse-mail.io",
        "message_date": "2026-10-08",
        "class": "interview_invite",
        "reason_code": "platform_sender",
        "date": "2026-10-20T10:00:00+01:00",
        "date_kind": "interview",
    }


@pytest.mark.parametrize(
    "start",
    [
        "a confirmation with no title",
        "a platform confirmation whose date header gives no day",
        "a listed platform's your-application-for subject with no second agreement",
        "a platform name as the employer",
        "a sender that is neither a platform nor an employer",
        "an email that is not a job email",
    ],
)
def test_nothing_is_added_without_an_employer_and_a_title_from_a_platform(flow, start):
    r = _by(flow, start)
    assert r["syncMessages"] == [] and r["verdictMessages"] == [] and r["cardBefore"] == []


def test_an_unrecognised_sender_is_never_read_and_the_list_never_selected(flow):
    r = _by(flow, "a sender that is neither a platform nor an employer")
    assert r["subjectOrBodyAsked"] is False
    assert all(not v["listRowSelected"] for v in flow.values())


def test_accepting_add_to_tracker_adds_it_with_an_undo(flow):
    after = _after(flow, "a rejection for an application nobody holds")
    (call,) = after["serverCalls"]
    assert call["body"]["entries"][0]["confirmed"] is True
    assert set(call["body"]["entries"][0]) <= ENTRY_KEYS | {"confirmed"}
    (row,) = after["cardAfter"]
    assert (row["kind"], row["value"]) == ("added", "added at Declined")  # a confirmed rejection lands at Declined
    assert [b["text"] for b in row["buttons"]] == ["Undo"]


# The worker's line that passes the student's Add on, as the built background.js spells it.
CONFIRMED_LINE = "    if (entry && entry.confirmed === true) out.confirmed = true;\n"


def test_taking_the_workers_confirmed_line_out_is_noticed(tmp_path):
    # The worker drops the field again: the accept arrives unconfirmed, the server stub suggests again, and the
    # card says so honestly instead of claiming an add.
    tree = _copy(tmp_path, "plant_confirmed")
    _patch(tree / "background.js", CONFIRMED_LINE, "")
    after = _after(_run(tree), "a rejection for an application nobody holds")
    (call,) = after["serverCalls"]
    assert "confirmed" not in call["body"]["entries"][0]
    (row,) = after["cardAfter"]
    assert row["value"] == "Could not add." and row["buttons"][0]["disabled"] is False


def test_taking_the_complete_check_out_is_noticed(tmp_path):
    tree = _copy(tmp_path, "plant_complete")
    _patch(tree / "inbox" / "gmail_entry.js", GATE_LINE, "if (isPlatform && extracted.messageDay)")
    flow = _run(tree)
    # No employer or title: the entry is refused by the worker, but the plant
    # must at least try to send it, which the real guard never does.
    assert flow["a confirmation with no title is not added"]["sentTypes"].count("YN_SYNC") == 1


# The add path's gate, as the built gmail_entry.js spells it.
GATE_LINE = "if (isPlatform && extracted.complete && extracted.messageDay)"


def test_taking_the_day_check_out_is_noticed(tmp_path):
    # The day check gone: an email whose date header gives no day reaches the sync again, where before this check
    # the header's own text (time of day included) went as the message date.
    tree = _copy(tmp_path, "plant_day")
    _patch(tree / "inbox" / "gmail_entry.js", GATE_LINE, "if (isPlatform && extracted.complete)")
    flow = _run(tree)
    assert flow["a platform confirmation whose date header gives no day is not added"]["sentTypes"].count("YN_SYNC") == 1


def test_taking_the_platform_gate_out_is_noticed(tmp_path):
    tree = _copy(tmp_path, "plant_gate")
    _patch(tree / "inbox" / "gmail_entry.js", "if (!candidates.length && !isPlatform) return;", "")
    flow = _run(tree)
    assert flow["a sender that is neither a platform nor an employer of his is never read"]["subjectOrBodyAsked"] is True


def test_taking_the_read_once_guard_out_is_noticed(tmp_path):
    tree = _copy(tmp_path, "plant_once")
    _patch(tree / "inbox" / "gmail_entry.js", "if (signature === ynInboxLastSignature) return;", "")
    flow = _run(tree)
    assert flow["the same message on the next poll is read once"]["sentTypes"].count("YN_SYNC") == 2


def test_a_card_that_is_never_painted_is_reported_by_scenario_name_and_the_run_goes_on(tmp_path, flow):
    # An unopened message read: the subject taken from the list row first. No scenario then extracts anything, so no
    # card is painted and the scenarios that click one have nothing to click. The runner used to throw on that, which
    # took every test down with it; it now records the scenario by name and finishes the run.
    tree = _copy(tmp_path, "plant_list_row")
    _patch(
        tree / "inbox" / "gmail_reader.js",
        'const subjectNode = d.querySelector("h2.hP");',
        'const subjectNode = d.querySelector("tr.zA td") || d.querySelector("h2.hP");',
    )
    altered = _run(tree)  # _run fails the test if the runner exits non-zero
    assert set(altered) == set(flow), "the run must go on through every scenario"
    name = "a LinkedIn confirmation for an application nobody holds is added, with an Undo"
    assert altered[name]["problem"] == "no card was painted, so there is no undo button to click"
    assert any(r["listRowSelected"] for r in altered.values()), "the plant reads the list row; the scenarios must see that"


def test_an_undo_that_always_claims_success_is_noticed(tmp_path):
    tree = _copy(tmp_path, "plant_undo")
    _patch(tree / "inbox" / "overlay.js", "undone = Boolean(got && (got.result === \"removed\" || got.result === \"restored\"));", "undone = true;")
    flow = _run(tree)
    (row,) = _after(flow, "an Undo the server does not know says Could not undo")["cardAfter"]
    assert row["value"] == "Undone."  # the plant lies; the real file says Could not undo.


def test_leaking_a_link_in_the_entry_is_noticed_by_the_wire_scan(tmp_path):
    tree = _copy(tmp_path, "plant_leak")
    # A worker that lets a url through on an email entry (its allowlist is the
    # last guard on the road) and a script that puts one in the entry.
    _patch(
        tree / "background.js",
        "    if (!email) return out;\n",
        "    if (email && entry && entry.url) out.url = entry.url;\n    if (!email) return out;\n",
    )
    _patch(
        tree / "inbox" / "gmail_entry.js",
        "    if (x.site) entry.site = x.site;",
        '    entry.url = "https://www.linkedin.com/comm/jobs/view/3900000001/" + "?" + "trackingId=abc123";\n'
        "    if (x.site) entry.site = x.site;",
    )
    problems = _payload_problems(_run(tree))
    assert any("keys outside the contract" in p for p in problems), problems
    assert any("trackingId" in p for p in problems), problems


def test_f1_a_listed_platform_subject_with_a_sign_off_is_added_with_that_employer(flow):
    r = _by(flow, "the same subject with a sign-off naming the employer is added")
    entry = _entry(r)
    assert (entry["employer"], entry["title"], entry["sender_domain"]) == ("Hollin Stores Ltd", "Retail Assistant", "reed.co.uk")
    assert set(entry) <= ENTRY_KEYS


def test_f1_taking_the_second_agreement_rule_out_makes_the_platform_subject_add(tmp_path):
    tree = _copy(tmp_path, "plant_f1")
    _patch(
        tree / "inbox" / "sender_rule.js",
        "ynInboxEmployerNamedElsewhere(employer, body, senderDomain)) valid.push",
        "body.toLowerCase().includes(employer.toLowerCase())) valid.push",
    )
    flow = _run(tree)
    r = _by(flow, "a listed platform's your-application-for subject with no second agreement")
    assert r["syncMessages"] != [], "the plant should have made the place an employer; the guard is not watching it"

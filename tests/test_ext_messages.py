"""The extension's application-tracking messages: YN_SYNC, YN_TRACK, YN_UNDO
and YN_EVIDENCE, each handled once in the worker and each reaching its one
server route, and the four older names that now lead to them.

run_ext_messages.mjs drives the real built worker against a fake server, the
three notice messages the popup and the options page send among them. The
static checks below hold the other half of the claim: nothing but the worker's
own alias table still names an older message, so every shipped sender speaks
the new ones, nothing in the extension still declines a row through the
observed-stage route to undo an add, and every message name the worker handles
is handled in exactly one place, whichever way the handler is written.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from contextlib import contextmanager
from pathlib import Path

import pytest

from tests.ext_js_source import blank_comments

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
FIXTURES = ROOT / "tests" / "ext_fixtures"
BACKGROUND = EXT / "src" / "ui" / "background"

OLDER_NAMES = ("LINKEDIN_TRACK", "LINKEDIN_UNDO_TRACK", "TRACK_JOB", "UNDO_TRACK")
NEW_NAMES = ("YN_SYNC", "YN_TRACK", "YN_UNDO", "YN_EVIDENCE")
NOTICE_NAMES = ("YN_READ_NOTICES", "YN_READ_NOTICE_SEEN", "YN_READ_UNDO")


def _run_node(script: str, env: dict[str, str] | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["node", str(FIXTURES / script)],
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        timeout=180,
        env={**os.environ, **(env or {})},
    )


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_each_message_round_trips_to_its_route_and_the_older_names_follow():
    proc = _run_node("run_ext_messages.mjs")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "run_ext_messages: all pass" in proc.stdout
    assert "FAIL" not in proc.stdout


def _source_files() -> list[Path]:
    return sorted(p for p in (EXT / "src").rglob("*.js") if p.is_file())


def test_only_the_workers_alias_table_names_an_older_message():
    offenders = []
    for path in _source_files():
        if path.name == "msg_track.js":
            continue
        text = path.read_text(encoding="utf-8")
        for name in OLDER_NAMES:
            if re.search(rf"""["']{name}["']""", text):
                offenders.append(f"{path.relative_to(EXT).as_posix()}: {name}")
    assert not offenders, "a sender or handler still uses an older message name: " + "; ".join(offenders)


# A message is handled where the worker compares its type with the name: a
# `case "NAME":` in a switch, or `msg.type === "NAME"` / `msg.type == "NAME"`
# (or the name written first). Every YN_ name counts, and so do the four older
# names the alias table still takes.
_HANDLED = "(?P<name>YN_[A-Z0-9_]+|" + "|".join(OLDER_NAMES) + ")"
HANDLER_FORMS = (
    re.compile(rf"""\bcase\s+["']{_HANDLED}["']\s*:"""),
    re.compile(rf"""\btype\s*={{2,3}}\s*["']{_HANDLED}["']"""),
    re.compile(rf"""["']{_HANDLED}["']\s*={{2,3}}\s*[\w$.\[\]]*\btype\b"""),
)


def handlers_of(background: Path) -> dict[str, list[str]]:
    """Each message name the worker handles, with every "file:line" that handles it."""
    found: dict[str, list[str]] = {}
    for path in sorted(background.rglob("*.js")):
        code = blank_comments(path.read_text(encoding="utf-8"))
        for number, line in enumerate(code.splitlines(), 1):
            for form in HANDLER_FORMS:
                for match in form.finditer(line):
                    found.setdefault(match.group("name"), []).append(f"{path.relative_to(background).as_posix()}:{number}")
    return found


def not_handled_once(handlers: dict[str, list[str]]) -> dict[str, list[str]]:
    return {name: places for name, places in sorted(handlers.items()) if len(places) != 1}


def test_each_message_the_worker_handles_is_handled_in_exactly_one_place():
    handlers = handlers_of(BACKGROUND)
    for name in (*NEW_NAMES, *NOTICE_NAMES, *OLDER_NAMES):
        assert name in handlers, f"{name} is not handled anywhere the scan can see: {sorted(handlers)}"
    assert not not_handled_once(handlers), "a message is handled in more than one place: " + str(not_handled_once(handlers))


def test_a_commented_out_handler_is_not_a_handler_and_a_real_one_in_any_form_is():
    quiet = '// case "YN_UNDO":\n/* msg.type === "YN_UNDO" */\n/**\n * if (msg.type == "YN_TRACK")\n */\n'
    assert [name for line in blank_comments(quiet).splitlines() for form in HANDLER_FORMS for name in form.findall(line)] == []
    for loud in ('case "YN_UNDO":', "case 'YN_UNDO' :", 'if (msg.type === "YN_UNDO")', "if (m.type == 'YN_UNDO')", 'if ("YN_UNDO" === msg.type)', 'if (type === "YN_UNDO")'):
        assert [name for form in HANDLER_FORMS for name in form.findall(loud)] == ["YN_UNDO"], loud


@pytest.fixture(scope="module")
def scratch_background(tmp_path_factory):
    """A copy of the worker's source folder, to plant a second handler in."""
    scratch = tmp_path_factory.mktemp("worker") / "background"
    shutil.copytree(BACKGROUND, scratch)
    assert not not_handled_once(handlers_of(scratch)), "the scratch copy is not clean to begin with"
    return scratch


@contextmanager
def planted_text(background: Path, name: str, old: str, new: str):
    path = background / name
    original = path.read_text(encoding="utf-8")
    assert original.count(old) == 1, f"{name}: the text to plant a handler after is in {original.count(old)} places, not one"
    path.write_text(original.replace(old, new), encoding="utf-8", newline="\n")
    try:
        yield
    finally:
        path.write_text(original, encoding="utf-8", newline="\n")


SYNC_CASE = '    case "YN_SYNC":\n      return ynSync(msg);'
HANDLE_OPEN = "async function handle(msg, sender) {"
LISTENER_OPEN = "chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {"
SAVE_OPEN = "async function ynHandleSaveMessages(msg, sender) {"
TRACKING_OPEN = "async function ynHandleTrackingSettingsMessages(msg, sender) {"
INBOX_OPEN = "async function ynHandleInboxMessages(msg, sender) {"
SECOND_HANDLERS = [
    ("a second YN_READ_NOTICES case in msg_sync.js", "msg_sync.js", SYNC_CASE, SYNC_CASE + '\n    case "YN_READ_NOTICES":\n      return { ok: true, notices: {} };', "YN_READ_NOTICES", "msg_sync.js"),
    ("a second YN_UNDO written as an if on msg.type", "dispatch.js", HANDLE_OPEN, HANDLE_OPEN + '\n  if (msg.type === "YN_UNDO") return { ok: true, results: [] };', "YN_UNDO", "dispatch.js"),
    ("a second YN_EVIDENCE written with loose equality", "worker_entry.js", LISTENER_OPEN, LISTENER_OPEN + '\n  if (msg.type == "YN_EVIDENCE") return false;', "YN_EVIDENCE", "worker_entry.js"),
    ("a second YN_SYNC written with the name first", "msg_save.js", SAVE_OPEN, SAVE_OPEN + '\n  if ("YN_SYNC" === msg.type) return { ok: true };', "YN_SYNC", "msg_save.js"),
    ("a second YN_READ_UNDO written as an if in msg_tracking.js", "msg_tracking.js", TRACKING_OPEN, TRACKING_OPEN + '\n  if (msg.type === "YN_READ_UNDO") return { ok: true };', "YN_READ_UNDO", "msg_tracking.js"),
    ("a second YN_READ_NOTICE_SEEN case in msg_inbox.js", "msg_inbox.js", INBOX_OPEN, INBOX_OPEN + '\n  switch (msg.type) {\n    case "YN_READ_NOTICE_SEEN":\n      return { ok: true };\n  }', "YN_READ_NOTICE_SEEN", "msg_inbox.js"),
    ("a second older name in msg_inbox.js", "msg_inbox.js", INBOX_OPEN, INBOX_OPEN + '\n  if (msg.type === "TRACK_JOB") return { ok: true };', "TRACK_JOB", "msg_inbox.js"),
]


@pytest.mark.parametrize("what,name,old,new,message,where", SECOND_HANDLERS, ids=[s[0] for s in SECOND_HANDLERS])
def test_planted_a_second_handler_for_a_message_is_refused_by_name(what, name, old, new, message, where, scratch_background):
    with planted_text(scratch_background, name, old, new):
        refused = not_handled_once(handlers_of(scratch_background))
        assert list(refused) == [message], refused
        assert len(refused[message]) == 2 and any(place.startswith(where + ":") for place in refused[message]), refused[message]
    assert not not_handled_once(handlers_of(scratch_background))


def test_planted_a_message_no_test_knows_handled_twice_is_refused(scratch_background):
    with planted_text(scratch_background, "msg_sync.js", SYNC_CASE, SYNC_CASE + '\n    case "YN_BRAND_NEW":\n      return { ok: true };'):
        with planted_text(scratch_background, "dispatch.js", HANDLE_OPEN, HANDLE_OPEN + '\n  if (msg.type === "YN_BRAND_NEW") return { ok: true };'):
            refused = not_handled_once(handlers_of(scratch_background))
            assert sorted(refused) == ["YN_BRAND_NEW"] and len(refused["YN_BRAND_NEW"]) == 2, refused
    assert not not_handled_once(handlers_of(scratch_background))


# The harness section for the three notice messages: take the handler out of
# the built worker (the one copy the popup and the options page reach), and the
# section must say which message went unanswered.
NOTICE_CASES = [
    ("the notices list", 'case "YN_READ_NOTICES":', 'case "YN_READ_NOTICES_X":', "YN_READ_NOTICES answers"),
    ("the seen message", 'case "YN_READ_NOTICE_SEEN":', 'case "YN_READ_NOTICE_SEEN_X":', "YN_READ_NOTICE_SEEN answers"),
    ("the undo message", 'case "YN_READ_UNDO":', 'case "YN_READ_UNDO_X":', "YN_READ_UNDO answers"),
]


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
@pytest.mark.parametrize("what,old,new,fragment", NOTICE_CASES, ids=[c[0] for c in NOTICE_CASES])
def test_planted_a_notice_message_the_worker_does_not_answer_is_caught_by_the_harness(what, old, new, fragment, tmp_path):
    copy = tmp_path / "extension"
    shutil.copytree(EXT, copy)
    built = (copy / "background.js").read_text(encoding="utf-8")
    assert built.count(old) == 1, f"background.js holds {old} {built.count(old)} times"
    (copy / "background.js").write_text(built.replace(old, new), encoding="utf-8", newline="\n")
    proc = _run_node("run_ext_messages.mjs", {"YN_EXT_DIR": str(copy)})
    assert proc.returncode != 0, "the harness passed although a notice message went unanswered:\n" + proc.stdout
    failures = [line for line in proc.stdout.splitlines() if line.startswith("  FAIL")]
    assert any(fragment in line for line in failures), (fragment, failures[:6])


def test_no_undo_declines_a_row_by_the_observed_stage_route():
    offenders = []
    for path in _source_files():
        text = path.read_text(encoding="utf-8")
        if re.search(r"""method\s*:\s*["']undo["']""", text):
            offenders.append(path.relative_to(EXT).as_posix())
    assert not offenders, "an undo still declines a row through the observed-stage route: " + "; ".join(offenders)

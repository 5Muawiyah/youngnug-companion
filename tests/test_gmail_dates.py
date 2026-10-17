"""Dates on the calendar: the day a Gmail header names, and the one day
and time an interview or assessment message states, in Europe/London.

tests/ext_fixtures/run_inbox_gmail_dates.mjs runs the shipped helpers
(extension/inbox/common.js) under Node's vm over gmail_dates.json and prints
one JSON line. A guard is done when it has been seen refusing something
put in, so the last tests take the year-less roll-forward guard out and a
wrong London offset in summer, and require the fixtures to notice both."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
RUNNER = ROOT / "tests" / "ext_fixtures" / "run_inbox_gmail_dates.mjs"
COMMON_JS = ROOT / "extension" / "inbox" / "common.js"
SRC_JS = ROOT / "extension" / "src" / "inbox" / "common" / "index.js"

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")

# The traps a date reader must give nothing for, each of which must be a fixture that gives nothing.
BRIEF_TRAPS = [
    "interview, notice period is not a date",
    "interview, available from is not the interview",
    "interview, a company registration in a signature",
    "interview, relative words alone give nothing",
]


def _run(source: Path | None = None) -> dict:
    env = dict(os.environ)
    if source is not None:
        env["YN_COMMON_SOURCE"] = str(source)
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
    for r in data["messageDays"]:
        if r["expect"] != r["actual"]:
            bad.append(f"header {r['header']!r} gave {r['actual']!r}, expected {r['expect']!r}")
    for r in data["stated"]:
        if r["expect"] != r["actual"]:
            bad.append(f"{r['name']!r} gave {r['actual']!r}, expected {r['expect']!r}")
    return bad


def _planted(tmp_path: Path, pattern: str, new: str) -> Path:
    text = COMMON_JS.read_text(encoding="utf-8")
    assert re.search(pattern, text), f"the shipped helpers no longer contain the text this plant edits: {pattern!r}"
    out = tmp_path / "common_planted.js"
    out.write_text(re.sub(pattern, lambda _m: new, text, count=1), encoding="utf-8")
    return out


def test_every_fixture_gives_what_it_expects():
    assert _failures(_run()) == []


def test_the_fixtures_cover_the_formats_and_traps_the_brief_names():
    data = _run()
    names = {r["name"] for r in data["stated"]}
    assert set(BRIEF_TRAPS) <= names, sorted(set(BRIEF_TRAPS) - names)
    by_name = {r["name"]: r for r in data["stated"]}
    for name in BRIEF_TRAPS:
        assert by_name[name]["actual"] is None, name
    assert len(data["messageDays"]) >= 5
    assert len(data["stated"]) >= 30


def test_a_summer_time_carries_plus_one_and_a_winter_time_plus_zero():
    by_name = {r["name"]: r["actual"] for r in _run()["stated"]}
    summer = [v for v in by_name.values() if v and v.endswith("+01:00")]
    winter = [v for v in by_name.values() if v and v.endswith("+00:00")]
    assert summer and winter
    for v in summer + winter:
        assert re.fullmatch(r"\d{4}-\d\d-\d\d(T\d\d:\d\d:00[+]0[01]:00)?", v), v


def test_a_year_less_past_date_gives_nothing():
    by_name = {r["name"]: r["actual"] for r in _run()["stated"]}
    assert by_name["interview, a date before the message was sent"] is None


def test_taking_the_roll_forward_guard_out_is_noticed(tmp_path):
    # Without the 120 day limit "3 October" in a message of 13 October rolls to
    # next year and is read as an interview a year away.
    plant = _planted(
        tmp_path,
        r"if \(\(Date\.UTC\(y, c\.m - 1, c\.d\) - Date\.UTC\(ay, am - 1, ad\)\) / 864e5 > 120\) return null;",
        "",
    )
    bad = _failures(_run(plant))
    assert any("a date before the message was sent" in b for b in bad), bad


def test_a_wrong_london_offset_in_summer_is_noticed(tmp_path):
    # An offset that is always winter's: a summer interview at 14:00 would be
    # stored an hour out.
    plant = _planted(tmp_path, r"return hits\.length === 1 \? hits\[0\] : null;", "return hits.length === 1 ? 0 : null;")
    bad = _failures(_run(plant))
    assert any("+01:00" in b for b in bad), bad


def test_the_shipped_bundle_is_the_built_source():
    # The Node run reads the built file; the build comment names the source.
    text = COMMON_JS.read_text(encoding="utf-8")
    assert "ynInboxResolveDate" in text and "ynInboxResolveDate" in SRC_JS.read_text(encoding="utf-8")
    assert "864e5 > 120" in text

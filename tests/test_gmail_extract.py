"""Employer and title extraction: what an opened confirmation gives the
tracker, and nothing else.

tests/ext_fixtures/run_inbox_gmail_extract.mjs runs the shipped helpers
(extension/inbox/common.js then sender_rule.js) under Node's vm over
tests/ext_fixtures/inbox_confirmations.json and prints one JSON line. Every
fixture is a table row: the employer, title, site, job id, message day and
stated date it must give, or nothing. A guard is done when it has been watched
refusing something put in, so the last tests take the platform-name blocklist,
the two-places-must-agree rule, the one-reading rule and the redirect unwrapping
out in turn, and require the fixtures to notice each."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
RUNNER = ROOT / "tests" / "ext_fixtures" / "run_inbox_gmail_extract.mjs"
FIXTURES = ROOT / "tests" / "ext_fixtures" / "inbox_confirmations.json"
SENDER_JS = ROOT / "extension" / "inbox" / "sender_rule.js"

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")

# The job platforms, plus the application systems: none is ever an employer.
PLATFORMS = [
    "LinkedIn", "Indeed", "Reed", "Civil Service Jobs", "Greenhouse", "Workday", "Lever", "Ashby", "Workable",
    "SmartRecruiters", "iCIMS", "Teamtailor", "SuccessFactors", "Recruitee", "Personio", "Pinpoint",
]


def _run(source: Path | None = None) -> dict:
    env = dict(os.environ)
    if source is not None:
        env["YN_SENDER_SOURCE"] = str(source)
    proc = subprocess.run(
        ["node", str(RUNNER)], capture_output=True, encoding="utf-8", cwd=str(ROOT), env=env, timeout=120
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    return json.loads(proc.stdout.strip().splitlines()[-1])


def _actual(plain: dict) -> dict:
    keys = ("employer", "title", "site", "siteJobId", "messageDay", "statedDate", "statedKind", "complete")
    return {k: plain[k] for k in keys}


def _failures(data: dict) -> list[str]:
    bad = []
    for r in data["results"]:
        got = _actual(r["plain"])
        if got != r["expect"]:
            bad.append(f"{r['name']!r} gave {got}, expected {r['expect']}")
        if r["wrappedJobId"] != r["plain"]["siteJobId"]:
            bad.append(f"{r['name']!r}: the job id through Google's redirect was {r['wrappedJobId']!r}")
        if r["carriesLink"]:
            bad.append(f"{r['name']!r}: a result carries a link, a query string or an address")
    for b in data["blocked"]:
        if not (b["platform"] and b["cleaned"] == ""):
            bad.append(f"platform name {b['name']!r} was not blocked")
    for b in data["notBlocked"]:
        if b["platform"] or not b["cleaned"]:
            bad.append(f"employer name {b['name']!r} was blocked")
    return bad


def _planted(tmp_path: Path, pattern: str, new: str) -> Path:
    text = SENDER_JS.read_text(encoding="utf-8")
    assert re.search(pattern, text), f"the shipped helpers no longer contain the text this plant edits: {pattern!r}"
    out = tmp_path / "sender_rule_planted.js"
    out.write_text(re.sub(pattern, lambda _m: new, text, count=1), encoding="utf-8")
    return out


def test_every_fixture_gives_what_it_expects():
    assert _failures(_run()) == []


def test_the_fixtures_cover_every_platform_shape_and_a_trap_for_each():
    fixtures = json.loads(FIXTURES.read_text(encoding="utf-8"))["fixtures"]
    shapes = {f["shape"] for f in fixtures}
    assert shapes == {"message_linkedin", "message_indeed", "message_reed", "message_application_system"}
    for shape in shapes:
        mine = [f for f in fixtures if f["shape"] == shape]
        assert any(f["expect"]["complete"] for f in mine), f"{shape}: no fixture that adds"
        assert any(not f["expect"]["complete"] for f in mine), f"{shape}: no fixture that must give nothing"
    for site in ("linkedin", "indeed", "reed"):
        assert any(f["expect"]["site"] == site and f["expect"]["site_job_id"] for f in fixtures), site
    assert any(f["expect"].get("stated_date") for f in fixtures)


def test_a_platform_name_is_never_an_employer_and_no_fixture_adds_without_both():
    data = _run()
    for r in data["results"]:
        p = r["plain"]
        assert p["complete"] == bool(p["employer"] and p["title"]), r["name"]
    adds = [r["plain"] for r in data["results"] if r["plain"]["complete"]]
    assert adds, "no fixture produced an add"
    for p in adds:
        assert not any(p["employer"].lower() == n.lower() for n in PLATFORMS), p
        assert p["title"].lower() not in {n.lower() for n in PLATFORMS}, p


def test_a_job_id_comes_out_the_same_through_googles_redirect_and_no_link_rides_along():
    data = _run()
    with_id = [r for r in data["results"] if r["plain"]["siteJobId"]]
    assert len(with_id) >= 4
    for r in with_id:
        assert r["wrappedJobId"] == r["plain"]["siteJobId"], r["name"]
    assert not [r["name"] for r in data["results"] if r["carriesLink"]]


def test_taking_the_platform_name_blocklist_out_is_noticed(tmp_path):
    plant = _planted(
        tmp_path,
        r"return key !== \"\" && YN_INBOX_PLATFORM_NAMES\.includes\(key\);",
        "return false;",
    )
    bad = _failures(_run(plant))
    assert any("platform name" in b and "was not blocked" in b for b in bad), bad
    assert any("Your application was sent to LinkedIn" in b or "platform's own name" in b for b in bad), bad


def test_taking_the_two_places_must_agree_rule_out_is_noticed(tmp_path):
    # The Indeed shape trusts "sent to <employer>" alone.
    plant = _planted(tmp_path, r"if \(!a \|\| !b \|\| !ynInboxSameText\(a, b\)\) return null;", "if (!a) return null;")
    bad = _failures(_run(plant))
    assert any("the two mentions of the employer disagree" in b for b in bad), bad


def test_taking_the_one_reading_rule_out_is_noticed(tmp_path):
    # Reed's "<title> at <employer>" takes the first split instead of refusing two.
    plant = _planted(tmp_path, r"return valid\.length === 1 \? valid\[0\] : null;", "return valid.length ? valid[0] : null;")
    bad = _failures(_run(plant))
    assert any("two readings" in b for b in bad), bad


def test_taking_the_redirect_unwrapping_out_is_noticed(tmp_path):
    plant = _planted(
        tmp_path,
        r"return inner \? ynInboxUnwrapLink\(inner\) : \"\";",
        'return "";',
    )
    bad = _failures(_run(plant))
    assert any("through Google's redirect" in b for b in bad), bad


def _clean(source: Path, texts: list[str]) -> list[str]:
    script = (
        'import vm from "node:vm";import fs from "node:fs";'
        "const c={URL};vm.createContext(c);"
        f'vm.runInContext(fs.readFileSync({json.dumps(str(ROOT / "extension/inbox/common.js"))},"utf8"),c);'
        f"vm.runInContext(fs.readFileSync({json.dumps(str(source))},\"utf8\"),c);"
        f"console.log(JSON.stringify({json.dumps(texts)}.map((t)=>c.ynInboxCleanName(t,\"employer\"))));"
    )
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", script], capture_output=True, encoding="utf-8", timeout=60
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    return json.loads(proc.stdout.strip().splitlines()[-1])


NOT_NAMES = ["https://acme.example/jobs", "someone@acme.example", "www.acme.example", "us", "Your application"]


def test_the_cleaner_refuses_a_link_an_address_and_a_generic_word():
    assert _clean(SENDER_JS, NOT_NAMES + ["Acme Ltd"]) == ["", "", "", "", "", "Acme Ltd"]


def test_taking_the_link_and_address_refusal_out_is_noticed(tmp_path):
    plant = _planted(tmp_path, re.escape('if (/[@<>]|:\\/\\/|\\bwww\\./i.test(text)) return "";'), "")
    assert _clean(plant, NOT_NAMES)[:3] != ["", "", ""]


# in "Your application for <title> at <place>" the place is the employer only
# when the message names it as the employer in a second, different shape.
def test_f1_a_place_nothing_else_names_as_the_employer_gives_no_add_and_a_sign_off_gives_one():
    data = _run()
    by = {r["name"]: r["plain"] for r in data["results"]}
    for start, employer in (
        ("Reed: a place the body only repeats", ""),
        ("Reed: the same subject with a sign-off", "Hollin Stores Ltd"),
        ("application system: a place the body only repeats", ""),
        ("application system: an on-behalf-of line", "Kingsway Distribution"),
        ("application system: a lookalike mention", ""),
        ("an employer's own domain that spells the place", "Calder Estates Ltd"),
        ("a domain that only looks like the place", ""),
    ):
        (name,) = [n for n in by if n.startswith(start)]
        assert by[name]["employer"] == employer and by[name]["complete"] == bool(employer), name


def test_taking_the_second_agreement_rule_out_is_noticed(tmp_path):
    # The place is trusted again whenever the body repeats it, as before the fix.
    plant = _planted(
        tmp_path,
        r"ynInboxEmployerNamedElsewhere\(employer, body, senderDomain\)\) valid\.push",
        "body.toLowerCase().includes(employer.toLowerCase())) valid.push",
    )
    bad = _failures(_run(plant))
    assert any("Reed: a place the body only repeats" in b for b in bad), bad
    assert any("application system: a place the body only repeats" in b for b in bad), bad


def test_taking_the_own_domain_agreement_out_or_loosening_it_is_noticed(tmp_path):
    out = _planted(tmp_path, r"return label\.length >= 4 && label === ynInboxNameKey\(employer\)\.replace\(/ /g, \"\"\);", "return false;")
    assert any("an employer's own domain" in b for b in _failures(_run(out)))
    loose = tmp_path / "loose"
    loose.mkdir()
    plant = _planted(
        loose,
        r"label === ynInboxNameKey\(employer\)\.replace\(/ /g, \"\"\)",
        'label.includes(ynInboxNameKey(employer).replace(/ /g, ""))',
    )
    assert any("a domain that only looks like" in b for b in _failures(_run(plant)))

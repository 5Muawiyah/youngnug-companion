"""The verified-sender rule (extension/inbox/sender_rule.js) and
its registrable-domain helper (extension/inbox/common.js).

Runs the SHIPPED files under Node's `vm` via
tests/ext_fixtures/run_inbox_pure.mjs and checks the four cases
by name: a lookalike domain refused; a platform sender naming
another employer refused; an employer-own subdomain accepted; a name
match without domain proof is a suggestion — plus the platform-sender
automatic-move case."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
RUN_SCRIPT = ROOT / "tests" / "ext_fixtures" / "run_inbox_pure.mjs"
SENDER_RULE_JS = ROOT / "extension" / "inbox" / "sender_rule.js"


def _run_node() -> dict:
    assert SENDER_RULE_JS.is_file(), "extension/inbox/sender_rule.js is missing"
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
def test_lookalike_domain_is_never_automatic():
    r = _run_node()["senderRule"]["lookalikeRefused"]
    assert r["verdict"] != "automatic", r


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_platform_sender_naming_another_employer_is_refused():
    r = _run_node()["senderRule"]["platformNamingAnotherEmployerRefused"]
    assert r["verdict"] == "none", r


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_employer_own_subdomain_is_accepted_automatically():
    r = _run_node()["senderRule"]["employerOwnSubdomainAccepted"]
    assert r["verdict"] == "automatic", r
    assert r["reasonCode"] == "employer_own_domain"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_name_match_without_domain_proof_is_a_suggestion_never_automatic():
    r = _run_node()["senderRule"]["nameOnlySuggestion"]
    assert r["verdict"] == "suggestion", r


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_a_sourced_platform_sender_naming_the_right_employer_is_automatic():
    r = _run_node()["senderRule"]["platformSenderAutomatic"]
    assert r["verdict"] == "automatic", r
    assert r["reasonCode"] == "platform_sender"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_registrable_domain_never_treats_a_lookalike_apex_as_equal():
    r = _run_node()["common"]
    assert r["lookalikeRefused"] is True
    assert r["subdomainAccepted"] is True
    for row in r["registrable"]:
        assert row["actual"] == row["expected"], row


def _trusted_domains() -> list[str]:
    js_text = SENDER_RULE_JS.read_text(encoding="utf-8")
    m = re.search(r"YN_INBOX_PLATFORM_DOMAINS\s*=\s*Object\.freeze\(\[(.*?)\]\)", js_text, re.S)
    assert m, "YN_INBOX_PLATFORM_DOMAINS array not found in sender_rule.js"
    return re.findall(r'"([^"]+)"', m.group(1))


def _senders_md() -> str:
    return (ROOT / "extension" / "src" / "inbox" / "SENDERS.md").read_text(encoding="utf-8")


def _automatic_table(md_text: str) -> dict[str, str]:
    """Each domain in the first column of SENDERS.md's automatic table, with the Source text of its row."""
    rows: dict[str, str] = {}
    for line in md_text.splitlines():
        cells = line.split("|")
        if not line.startswith("|") or len(cells) < 4:
            continue
        first = cells[1].strip()
        if first.lower() == "domain" or set(first) <= set("-: "):
            continue
        for host in re.findall(r"`([^`]+)`", first):
            rows[host] = "|".join(cells[3:])
    return rows


def test_every_platform_domain_in_senders_md_is_cited():
    """The set sender_rule.js trusts for an automatic move and the automatic table of
    SENDERS.md are the same set, and every row of that table links the vendor's own page:
    a domain added to one without the other, or trusted on a row that cites nothing, is a
    silent drift between the code and its own citation record."""
    domains = _trusted_domains()
    assert len(domains) >= 10
    assert len(set(domains)) == len(domains), "a platform domain is listed twice"
    table = _automatic_table(_senders_md())
    missing = [d for d in domains if d not in table]
    assert not missing, f"platform domain(s) missing a row in the SENDERS.md automatic table: {missing}"
    unlinked = [d for d in domains if not re.search(r"https?://", table[d])]
    assert not unlinked, f"platform domain(s) whose SENDERS.md row links no vendor page: {unlinked}"
    untrusted = sorted(set(table) - set(domains))
    assert not untrusted, f"SENDERS.md lists {untrusted} in its automatic table but sender_rule.js does not trust them"


def test_a_domain_with_no_vendor_page_is_not_trusted_for_an_automatic_move():
    """myworkday.com had only a university's IT guide behind it, with no link. It is a
    name-match domain in SENDERS.md, so it is not in the set the rule trusts."""
    assert "myworkday.com" not in _trusted_domains()
    md_text = _senders_md()
    assert "myworkday.com" not in _automatic_table(md_text)
    _, _, name_match = md_text.partition("## Not on the automatic list")
    assert "`myworkday.com`" in name_match


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_employer_own_domain_without_the_name_is_a_suggestion_never_automatic():
    """The employer's own domain sent it but the message never spells the
    employer's name: the domain proof earns a suggestion the student
    confirms, never a silent move and never nothing at all (before this
    pin the suggestion state was unreachable from a real message)."""
    r = _run_node()["senderRule"]["domainOnlySuggestion"]
    assert r["verdict"] == "suggestion", r
    assert r["reasonCode"] == "domain_only"

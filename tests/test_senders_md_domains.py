"""extension/src/inbox/SENDERS.md names vendor domains and nothing narrower.

Every domain written in backticks in that file is one of two things: an apex
(two labels, or three under a UK suffix such as co.uk, the same suffixes the
extension's own registrable-domain helper knows), or a sending subdomain that
the automatic table lists in its first column because the vendor documents it
as its own sender. A name in front of a vendor's apex is one employer's account
on that vendor, so it is refused wherever it is written.

A row of the automatic table counts only when its Source column carries a link
to the vendor's page. The file's own rule is a link for every claim, so a row
with no link is refused, whether it names an apex or a subdomain, and a
subdomain written as such a row is not a documented sender.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SENDERS_MD = ROOT / "extension" / "src" / "inbox" / "SENDERS.md"
COMMON_JS = ROOT / "extension" / "inbox" / "common.js"

# Backticked text with the shape of a host name. A file name such as common.js
# has the same shape, so these endings are not read as domains.
FILE_ENDINGS = {"js", "mjs", "cjs", "json", "md", "py", "css", "html", "txt", "png", "gif", "svg", "yml", "yaml", "zip"}
HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}")
LINK = re.compile(r"https?://")


def _uk_suffixes() -> set[str]:
    text = COMMON_JS.read_text(encoding="utf-8")
    m = re.search(r"YN_INBOX_TWO_LABEL_UK_SUFFIXES\s*=\s*(?:/\*.*?\*/\s*)?new Set\(\[(.*?)\]\)", text, re.S)
    assert m, "the two-label UK suffix set was not found in extension/inbox/common.js"
    return set(re.findall(r'"([a-z.]+)"', m.group(1)))


def _is_apex(host: str, suffixes: set[str]) -> bool:
    labels = host.split(".")
    if len(labels) == 2:
        return True
    return len(labels) == 3 and ".".join(labels[1:]) in suffixes


def _backticked_hosts(line: str):
    for m in re.finditer(r"`([^`]+)`", line):
        token = m.group(1).strip()
        if HOST.fullmatch(token) and token.rsplit(".", 1)[1] not in FILE_ENDINGS:
            yield token


def _table_rows(lines: list[str]):
    """Each row of the automatic table: its line number, the hosts in its first
    column and its Source text (everything after the Vendor column)."""
    for n, line in enumerate(lines, 1):
        cells = line.split("|")
        if not line.startswith("|") or len(cells) < 3:
            continue
        first = cells[1].strip()
        if first.lower() == "domain" or set(first) <= set("-: "):
            continue
        yield n, list(_backticked_hosts(first)), "|".join(cells[3:])


def _table_senders(lines: list[str]) -> set[str]:
    """The hosts in the first column of the automatic table's rows that carry a link."""
    out: set[str] = set()
    for _, hosts, source in _table_rows(lines):
        if LINK.search(source):
            out.update(hosts)
    return out


def senders_md_problems(text: str, suffixes: set[str]) -> list[str]:
    lines = text.splitlines()
    unlinked = {n: hosts for n, hosts, source in _table_rows(lines) if hosts and not LINK.search(source)}
    documented = _table_senders(lines)
    problems = []
    for n, line in enumerate(lines, 1):
        if n in unlinked:
            problems.append(
                f"SENDERS.md:{n}: {', '.join(unlinked[n])} is a row of the automatic table with no link; "
                "a documented sender cites the vendor's own page"
            )
            continue
        for host in _backticked_hosts(line):
            if _is_apex(host, suffixes) or host in documented:
                continue
            problems.append(
                f"SENDERS.md:{n}: {host} is a subdomain and the automatic table does not list it "
                "as a documented sender; write the vendor's apex instead"
            )
    return problems


def test_senders_md_holds_apexes_and_documented_senders_only():
    text = SENDERS_MD.read_text(encoding="utf-8")
    suffixes = _uk_suffixes()
    assert "co.uk" in suffixes
    lines = text.splitlines()
    documented = _table_senders(lines)
    assert len(documented) >= 15, f"the automatic table was not read: {sorted(documented)}"
    everywhere = {h for line in lines for h in _backticked_hosts(line)}
    assert len(everywhere) > len(documented), "the domains outside the table were not read"
    problems = senders_md_problems(text, suffixes)
    assert not problems, "\n".join(problems)


# A small file of the same shape, so the rule is checked on its own and a bad line in the real
# file fails the one test above and not these.
TABLE = (
    "| Domain | Vendor | Source |\n"
    "|---|---|---|\n"
    "| `hire.lever.co` | Lever | [a page](https://vendor.example/lever) |\n"
    "| `us.greenhouse-mail.io`, `greenhouse-mail.io` | Greenhouse | [a page](https://vendor.example/greenhouse) |\n"
)
LISTS = "\n- `hirevue.com`, `jobtrain.co.uk`\n"
SAMPLE = TABLE + LISTS


def test_the_rule_refuses_an_employer_tenant_subdomain_by_name():
    suffixes = _uk_suffixes()
    assert senders_md_problems(SAMPLE, suffixes) == []
    for tenant in ("acme.hirevue.com", "acme.successfactors.com", "careers.jobtrain.co.uk"):
        problems = senders_md_problems(SAMPLE + f"- `{tenant}`\n", suffixes)
        assert len(problems) == 1 and tenant in problems[0], (tenant, problems)


def test_the_rule_refuses_a_table_row_with_no_link_by_name():
    suffixes = _uk_suffixes()
    # a tenant subdomain written as a row of the automatic table, citing nothing
    row = "| `acme.hirevue.com` | HireVue | a page |\n"
    problems = senders_md_problems(TABLE + row + LISTS, suffixes)
    assert len(problems) == 1 and "acme.hirevue.com" in problems[0] and "no link" in problems[0], problems
    # the row names the vendor's page: a subdomain the table documents, accepted
    linked = "| `acme.hirevue.com` | HireVue | [HireVue help](https://vendor.example/hirevue) |\n"
    assert senders_md_problems(TABLE + linked + LISTS, suffixes) == []
    # an apex row that cites no page is refused as well: the rule is a link for every row
    apex = "| `myworkday.com` | Workday | per a university's IT guide |\n"
    problems = senders_md_problems(TABLE + apex + LISTS, suffixes)
    assert len(problems) == 1 and "myworkday.com" in problems[0], problems
    # a subdomain elsewhere in the file is not documented by a row that cites nothing
    problems = senders_md_problems(TABLE + row + LISTS + "- `acme.hirevue.com`\n", suffixes)
    assert len(problems) == 2 and all("acme.hirevue.com" in p for p in problems), problems


def test_the_rule_accepts_what_the_file_documents():
    suffixes = _uk_suffixes()
    # a documented sending subdomain, a vendor apex and a three-label UK apex
    for host in ("hire.lever.co", "us.greenhouse-mail.io", "hirevue.com", "jobtrain.co.uk"):
        assert senders_md_problems(SAMPLE + f"- `{host}`\n", suffixes) == [], host
    # a file name in backticks is not a domain
    assert senders_md_problems(SAMPLE + "- `sender_rule.js` and `common.js`\n", suffixes) == []

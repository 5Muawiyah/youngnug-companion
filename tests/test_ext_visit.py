"""The page wiring (extension/src/common/site_wire) on the student's own tab.

run_ext_visit.mjs drives it in jsdom: opening a site's applications page reads
the list, sends it and says what that added or updated, with an Undo for
exactly those changes; the Apply click still marks one application with its
own Undo; a page the daily read opened in a tab of its own is left alone; the
registry and the wiring ask the same question of an address; and a click the
page's own script dispatched on the Apply control is not acted on, with
trustedOnly: true and as each site's shipped content script starts the wiring.
The static check below holds the one constant the two files must share.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
FIXTURES = ROOT / "tests" / "ext_fixtures"

needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")


@needs_node
def test_the_page_wiring_reads_the_students_own_visit_and_offers_an_undo():
    proc = subprocess.run(
        ["node", str(FIXTURES / "run_ext_visit.mjs")],
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        timeout=240,
        env=dict(os.environ),
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "run_ext_visit: all pass" in proc.stdout
    assert "FAIL" not in proc.stdout


def test_the_wiring_and_the_registry_name_the_same_fragment():
    registry = (EXT / "common" / "site_registry.js").read_text(encoding="utf-8")
    wire = (EXT / "common" / "site_wire.js").read_text(encoding="utf-8")
    one = re.search(r'YN_READ_TAB_HASH = "([^"]+)"', registry)
    two = re.search(r'YN_WIRE_READ_HASH = "([^"]+)"', wire)
    assert one and two and one.group(1) == two.group(1) == "#yn-daily-read"


# ------------------------------------------------ a wall or a check, taken back out


def _run_visit(ext_dir: Path | None = None) -> subprocess.CompletedProcess:
    env = dict(os.environ)
    if ext_dir is not None:
        env["YN_EXT_DIR"] = str(ext_dir)
    return subprocess.run(
        ["node", str(FIXTURES / "run_ext_visit.mjs")], capture_output=True, text=True, cwd=str(ROOT), timeout=240, env=env
    )


# Each is one line of the built page wiring with a rule taken out; the suite
# must say which kind of page it then reads.
CHECK_VIOLATIONS = [
    (
        "the site's own check",
        "if (ynWireSafe(() => mod.challenge(doc))) return true;",
        "",
        "the site's own check: the page is left alone",
    ),
    (
        "the generic check",
        'return typeof generic !== "string" || generic !== "";',
        "return false;",
        "a generic interstitial title: the page is left alone",
    ),
    (
        "failing closed when the generic check cannot run",
        'return typeof generic !== "string" || generic !== "";',
        'return typeof generic === "string" && generic !== "";',
        "a generic check that throws: the page is left alone",
    ),
]


@needs_node
@pytest.mark.parametrize("what,old,new,fragment", CHECK_VIOLATIONS, ids=[v[0] for v in CHECK_VIOLATIONS])
def test_planted_a_wall_or_check_the_wiring_no_longer_asks_about_is_caught(what, old, new, fragment, tmp_path):
    copy = tmp_path / "extension"
    shutil.copytree(EXT, copy)
    path = copy / "common" / "site_wire.js"
    text = path.read_text(encoding="utf-8")
    assert text.count(old) == 1, f"the text to plant a violation in is there {text.count(old)} times"
    path.write_text(text.replace(old, new), encoding="utf-8", newline="\n")
    proc = _run_visit(copy)
    assert proc.returncode != 0, "the suite passed although the wiring stopped asking: " + what
    failures = [line for line in proc.stdout.splitlines() if line.startswith("  FAIL")]
    assert any(fragment in line for line in failures), (fragment, failures[:6])


# ------------------------------------- a click the page dispatched, put back in

# The wiring acts on the student's own click only. Each is the built page wiring
# with that rule taken out: the filter itself, and the filter being on unless a
# caller lifts it (the shipped content scripts pass no options). The suite must
# name the click it then acts on.
SITES = ("linkedin", "indeed", "reed", "civil_service")
SHIPPED_START = "{site}: as its shipped content script starts the wiring"
TRUST_VIOLATIONS = [
    (
        "the filter removed",
        "if (trustedOnly && e.isTrusted === false) return;",
        "",
        ["with trustedOnly: true, a click the page dispatched on the Apply control saves and marks nothing"]
        + [SHIPPED_START.format(site=s) for s in SITES],
    ),
    (
        "the filter off unless asked for",
        "const trustedOnly = opts.trustedOnly !== false;",
        "const trustedOnly = opts.trustedOnly === true;",
        [SHIPPED_START.format(site=s) for s in SITES],
    ),
]


@needs_node
@pytest.mark.parametrize("what,old,new,fragments", TRUST_VIOLATIONS, ids=[v[0] for v in TRUST_VIOLATIONS])
def test_planted_a_wiring_that_acts_on_a_click_the_page_dispatched_is_caught(what, old, new, fragments, tmp_path):
    copy = tmp_path / "extension"
    shutil.copytree(EXT, copy)
    path = copy / "common" / "site_wire.js"
    text = path.read_text(encoding="utf-8")
    assert text.count(old) == 1, f"the text to plant a violation in is there {text.count(old)} times"
    path.write_text(text.replace(old, new), encoding="utf-8", newline="\n")
    proc = _run_visit(copy)
    assert proc.returncode != 0, "the suite passed although the wiring acts on a click the page dispatched: " + what
    failures = [line for line in proc.stdout.splitlines() if line.startswith("  FAIL")]
    for fragment in fragments:
        assert any(fragment in line for line in failures), (fragment, failures[:8])


def test_the_registered_page_scripts_carry_the_generic_check_the_wiring_asks():
    worker = (EXT / "background.js").read_text(encoding="utf-8")
    shared = re.search(r"(?:const|var) YN_SITE_SHARED_FILES = \[(.*?)\];", worker, re.S)
    assert shared, "the worker no longer lists the files every site's script shares"
    files = re.findall(r'"([^"]+)"', shared.group(1))
    assert files.index("common/challenge_detect.js") < files.index("common/site_wire.js"), files

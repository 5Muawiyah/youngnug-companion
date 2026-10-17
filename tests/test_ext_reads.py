"""The daily read: a site's applications page read once a day in the background
(chrome.alarms), by fetch parsed in the offscreen page or by a background tab.

run_ext_reads.mjs drives the real built service worker, the real offscreen page
and a fake clock against pages served on this machine. This file holds the
claims that suite cannot make for itself:

  * a reader BUNDLED into a build (not a stand-in handed to the runner) is the
    one the runner calls, for a fetched page and for a tab;
  * each guard is shown to refuse a seeded violation: a reader that clicks, a
    wiring that does not leave the read's own tab alone, and a worker that
    drops one of its gates, its once-a-day rule, its switch-off, its cookies,
    its challenge check or the page's own address;
  * nothing the read does can click, submit or dispatch, by the source alone;
  * the offscreen page, the manifest and the build list agree.

The page wiring on the student's own tab is test_ext_visit.py.
"""

from __future__ import annotations

import importlib.util
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
SRC = EXT / "src"
FIXTURES = ROOT / "tests" / "ext_fixtures"

needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")


def _run_node(script: str, env: dict[str, str] | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["node", str(FIXTURES / script)],
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        timeout=240,
        env={**os.environ, **(env or {})},
    )


def _passed(proc: subprocess.CompletedProcess, name: str) -> None:
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert f"{name}: all pass" in proc.stdout
    assert "FAIL" not in proc.stdout


def _failed(proc: subprocess.CompletedProcess, fragment: str) -> None:
    assert proc.returncode != 0, "the suite passed although a violation was put in:\n" + proc.stdout
    failures = [line for line in proc.stdout.splitlines() if line.startswith("  FAIL")]
    assert any(fragment in line for line in failures), (fragment, failures[:6])


@needs_node
def test_the_daily_read_against_the_built_worker_the_offscreen_page_and_a_fake_clock():
    _passed(_run_node("run_ext_reads.mjs"), "run_ext_reads")


# ---------------------------------------------------------------- bundled readers

READER = """// A reader of the kind a site's folder holds, bundled into the build.
export function readJob(document) {
  return null;
}
export function findApplyControl(target) {
  return null;
}
export function detectSubmitted(document) {
  return null;
}
export function readApplications(document) {
  return [...document.querySelectorAll("li.application")].map((li) => ({
    site_job_id: li.getAttribute("data-job"),
    url: li.querySelector("a").href,
    title: li.querySelector("a").textContent.trim(),
    employer: li.querySelector(".e").textContent.trim(),
    status_raw: li.querySelector(".s").textContent.trim(),
  }));
}
export const applicationsPage = { url: "%(url)s", mode: "%(mode)s" };
export function challenge(document) {
  return !!document.getElementById("wall");
}
"""


def _load_build_script():
    spec = importlib.util.spec_from_file_location("build_extension_reads", ROOT / "scripts" / "build_extension.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def bundled_tree(tmp_path_factory):
    """A copy of the extension whose Reed module reads a fetched page and whose
    Indeed module reads a page in a tab, built the way the real build is."""
    build = _load_build_script()
    assert build.ESBUILD.exists(), f"esbuild is not installed at {build.ESBUILD}"
    holder = tmp_path_factory.mktemp("bundled")
    scratch = holder / "extension"
    shutil.copytree(EXT, scratch)
    (scratch / "src" / "sites" / "reed" / "index.js").write_text(
        READER % {"url": "https://www.reed.co.uk/account/applications", "mode": "fetch"}, encoding="utf-8", newline="\n"
    )
    (scratch / "src" / "sites" / "indeed" / "index.js").write_text(
        READER % {"url": "https://myjobs.indeed.com/applied", "mode": "tab"}, encoding="utf-8", newline="\n"
    )
    # esbuild writes each file's path, relative to where it runs, into the bundle
    with pytest.MonkeyPatch.context() as mp:
        mp.chdir(holder)
        build.SRC = scratch
        build.ENTRIES_FILE = scratch / "src" / "entries.json"
        build._build_src_bundles()
    return scratch


@needs_node
def test_a_reader_bundled_into_the_build_is_the_one_the_runner_calls(bundled_tree):
    proc = _run_node("run_ext_reads.mjs", {"YN_EXT_DIR": str(bundled_tree), "YN_BUNDLED_READER": "reed,indeed"})
    _passed(proc, "run_ext_reads")
    assert "a reader bundled into the build is the one the runner calls: reed" in proc.stdout
    assert "a reader bundled into the build is the one the runner calls: indeed" in proc.stdout
    assert "(tab): the read ran" in proc.stdout and "(fetch): the read ran" in proc.stdout


def _patched(tree: Path, name: str, old: str, new: str, tmp_path: Path) -> Path:
    """A copy of `tree` whose built file `name` has `old` replaced by `new`."""
    copy = tmp_path / "extension"
    shutil.copytree(tree, copy)
    path = copy / name
    text = path.read_text(encoding="utf-8")
    assert text.count(old) == 1, f"{name}: the text to plant a violation in is not there exactly once ({text.count(old)})"
    path.write_text(text.replace(old, new), encoding="utf-8", newline="\n")
    return copy


@needs_node
def test_planted_a_wiring_that_does_not_leave_the_reads_own_tab_alone_is_caught(bundled_tree, tmp_path):
    copy = _patched(bundled_tree, "common/site_wire.js", 'YN_WIRE_READ_HASH = "#yn-daily-read"', 'YN_WIRE_READ_HASH = "#yn-not-it"', tmp_path)
    proc = _run_node("run_ext_reads.mjs", {"YN_EXT_DIR": str(copy), "YN_BUNDLED_READER": "indeed"})
    _failed(proc, "stayed quiet")


@needs_node
def test_planted_a_reader_that_clicks_a_link_is_caught_by_the_tripwire():
    proc = _run_node("run_ext_reads.mjs", {"YN_PLANT_CLICK": "1"})
    _failed(proc, "no click, dispatchEvent, submit or requestSubmit fired during a read")


# Each is one line of the built worker (or of a file the offscreen page loads)
# with a rule taken out; the suite must notice every one.
VIOLATIONS = [
    ("the permission gate", "background.js", 'if (!granted) return { ok: false, at: "permission" };', "", "permission"),
    ("the sign-in gate", "background.js", 'if (!settings.token) return { ok: false, at: "signedin" };', "", "signedin"),
    ("the master gate", "background.js", 'if (!tracking.on) return { ok: false, at: "master" };', "", "master"),
    ("the once-a-day rule", "background.js", 'if (await ynReadReadToday(site.id)) return { ran: false, stoppedAt: "today" };', "", "a second alarm the same day reads nothing"),
    ("the switch-off after a stop", "background.js", "tracking.sync[site.id] = false;", "", "Reed's daily read is off"),
    ("the cookies", "background.js", 'credentials: "include",', 'credentials: "omit",', "with the student's cookies"),
    ("the generic challenge check", "common/site_read.js", 'generic = typeof ynBlockedReason === "function" ? ynBlockedReason(doc) : null;', 'generic = "";', "the read stops"),
    ("the generic check failing closed when it throws", "common/site_read.js", "    } catch {\n      generic = null;\n    }", '    } catch {\n      generic = "";\n    }', "a generic check that throws: the read stops"),
    ("the generic check failing closed when it is not loaded", "common/site_read.js", "ynBlockedReason(doc) : null;", 'ynBlockedReason(doc) : "";', "a generic check that is not there: the read stops"),
    ("the body read before a 5xx is called an error", "background.js", "if (resp.status >= 500) return ynReadServerError(site, resp, wanted);", 'if (resp.status >= 500) return ynReadFailed("the site had an error (" + resp.status + ")");', "an HTTP 503 with a bot check: the read stops"),
    ("the stop checked again before the fetch", "background.js", 'if (await ynStopReason()) return ynReadFailed("the stop is on");\n    let resp;', "let resp;", "fetch: no request is made"),
    ("the stop checked again before the tab opens", "background.js", 'if (await ynStopReason()) return ynReadFailed("the stop is on");\n    let tabId = null;', "let tabId = null;", "tab: a stop raised after the gates"),
    ("the kept tokens when the call did not answer", "background.js", "      } else {\n        offered = true;\n      }", "      } else {\n        delete kept[id];\n        await chrome.storage.local.set({ [YN_READ_UNDO_KEY]: kept });\n      }", "an Undo the tracker does not answer says it could not"),
    ("a notice already settled being rewritten", "background.js", 'else if (notice && notice.undo !== true && typeof notice.text === "string" && notice.text) {', "else if (false) {", "a stale press on a notice already settled leaves it saying Undone."),
    ("the page's own address", "offscreen/parse.js", "ynOffscreenSetBase(doc, msg.url);", "", "resolve against the page it was fetched from"),
]


@needs_node
@pytest.mark.parametrize("what,name,old,new,fragment", VIOLATIONS, ids=[v[0] for v in VIOLATIONS])
def test_planted_a_rule_taken_out_of_the_read_is_caught(what, name, old, new, fragment, tmp_path):
    copy = _patched(EXT, name, old, new, tmp_path)
    proc = _run_node("run_ext_reads.mjs", {"YN_EXT_DIR": str(copy)})
    _failed(proc, fragment)


# ------------------------------------------------------------------ the source


READ_SOURCES = sorted((SRC / "ui" / "background").glob("read_*.js")) + [
    SRC / "common" / "site_read" / "index.js",
    SRC / "ui" / "offscreen_parse" / "index.js",
]
DISPATCHERS = re.compile(r"\.click\s*\(|dispatchEvent|\.submit\s*\(|requestSubmit|new\s+(?:Mouse|Keyboard|Pointer|Input)?Event\s*\(|\.focus\s*\(")


def test_nothing_in_the_read_can_click_submit_or_dispatch():
    offenders = []
    for path in READ_SOURCES:
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            code = line.strip()
            if code.startswith("//") or code.startswith("*") or code.startswith("/*"):
                continue
            if DISPATCHERS.search(code):
                offenders.append(f"{path.relative_to(ROOT).as_posix()}:{number}: {code}")
    assert len(READ_SOURCES) >= 9
    assert not offenders, "the read's own code clicks, submits or dispatches: " + "; ".join(offenders)


def test_the_offscreen_page_loads_what_it_reads_with_before_its_own_script():
    html = (EXT / "offscreen" / "parse.html").read_text(encoding="utf-8")
    scripts = re.findall(r'<script[^>]*\ssrc="([^"]+)"', html)
    assert scripts == ["../common/challenge_detect.js", "../common/site_registry.js", "../common/site_read.js", "parse.js"]
    assert len(re.findall(r"<script", html)) == len(scripts), "an inline script in the offscreen page"
    for src in scripts:
        assert (EXT / "offscreen" / src).resolve().is_file(), src


def description_problems(description: str) -> list[str]:
    """What is wrong with a manifest description that has to say, in one honest
    sentence, what the extension does: it no longer runs only when clicked."""
    problems = []
    if re.search(r"\bonly when you click\b", description, re.I):
        problems.append("it still says it runs only when you click it")
    if not re.search(r"once a day", description) or not re.search(r"switch", description):
        problems.append("it does not say the daily read happens once a day, when the student switches it on")
    if not description.rstrip().endswith(".") or re.search(r"[.!?]\s+\S", description.rstrip()):
        problems.append("it is not one sentence")
    if re.search(r"[\u2013\u2014]", description):
        problems.append("it has a dash")
    if len(description) > 132:
        problems.append("it is over the store limit of 132 characters")
    return problems


def test_the_manifest_description_says_what_the_extension_now_does_in_one_sentence():
    manifest = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    assert description_problems(manifest["description"]) == [], manifest["description"]


def test_the_description_before_the_daily_read_is_refused_by_name():
    before = (
        "Your YoungNug helper: capture any job, read company sentiment, and fill applications, in YOUR own "
        "browser session. Runs ONLY when you click it. Captcha = stop. Never auto-submits."
    )
    problems = description_problems(before)
    assert "it still says it runs only when you click it" in problems, problems
    assert "it does not say the daily read happens once a day, when the student switches it on" in problems, problems
    assert "it is not one sentence" in problems, problems


def test_a_description_over_the_store_limit_is_refused_by_name():
    long = "Saves jobs when asked; on sites you switch on it notes Apply clicks and reads your applications page once a day, " + "and " * 8 + "it never submits."
    assert "it is over the store limit of 132 characters" in description_problems(long)


def test_the_new_shipped_files_are_listed_and_the_manifest_asks_for_what_the_read_uses():
    entries = json.loads((SRC / "entries.json").read_text(encoding="utf-8"))
    assert entries["offscreen/parse.js"]["entry"] == "src/ui/offscreen_parse/index.js"
    assert entries["common/site_read.js"]["entry"] == "src/common/site_read/index.js"
    manifest = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    assert "alarms" in manifest["permissions"] and "offscreen" in manifest["permissions"]
    # Notifications stay a full-build permission: the read shows its notices only where it exists.
    assert "notifications" not in manifest["permissions"]
    assert "notifications" not in manifest.get("optional_permissions", [])

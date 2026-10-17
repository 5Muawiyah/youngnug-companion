"""The daily read on the options page and in the popup: the Civil Service Jobs
row, a daily-read switch under each job site, the site's last notice with its
Undo, and the one-line disclosure.

run_ext_read_ui.mjs drives the real options.html, popup.html and built scripts
in jsdom against a fake chrome. The static checks below hold the other half:
both pages load the shared notice file in order, the notice file never writes
markup, and the manifest carries the Civil Service Jobs address as an optional
host only. Each seeded violation builds a scratch copy of the extension with
one rule taken out and shows the suite refusing it by name.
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
FIXTURES = ROOT / "tests" / "ext_fixtures"
SUITE = "run_ext_read_ui.mjs"
CIVIL_HOST = "https://www.civilservicejobs.service.gov.uk/*"

needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")


def _run_node(env: dict[str, str] | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["node", str(FIXTURES / SUITE)],
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        timeout=240,
        env={**os.environ, **(env or {})},
    )


@needs_node
def test_the_daily_read_rows_notices_and_undo_on_both_pages():
    proc = _run_node()
    assert proc.returncode == 0, proc.stdout[-3000:] + proc.stderr
    assert "run_ext_read_ui: all pass" in proc.stdout
    assert "FAIL" not in proc.stdout


def test_both_pages_load_the_notice_file_after_the_settings_file():
    for page in ("options.html", "popup.html"):
        html = (EXT / page).read_text(encoding="utf-8")
        scripts = re.findall(r'<script src="([^"]+)"', html)
        assert "common/read_notices.js" in scripts, page
        assert scripts.index("common/tracking_settings.js") < scripts.index("common/read_notices.js"), page
        assert scripts.index("common/read_notices.js") < scripts.index(page.replace(".html", ".js")), page


def test_the_notice_file_is_a_listed_shipped_file_and_never_writes_markup():
    entries = json.loads((EXT / "src" / "entries.json").read_text(encoding="utf-8"))
    assert entries["common/read_notices.js"]["entry"] == "src/common/read_notices/index.js"
    assert (EXT / "common" / "read_notices.js").is_file()
    for rel in ("src/common/read_notices/index.js", "src/ui/popup/read_line.js", "src/ui/options/tracking_ui.js"):
        text = (EXT / rel).read_text(encoding="utf-8")
        assert "innerHTML" not in text and "insertAdjacentHTML" not in text, f"{rel} writes markup"


def test_the_civil_service_jobs_address_is_an_optional_host_never_a_granted_one():
    manifest = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    assert CIVIL_HOST in manifest["optional_host_permissions"]
    assert CIVIL_HOST not in manifest["host_permissions"]
    assert manifest["version"] == "0.21.0"
    assert {"alarms", "offscreen"} <= set(manifest["permissions"])
    assert "notifications" not in manifest["permissions"]


def _build_script():
    spec = importlib.util.spec_from_file_location("build_extension_scratch", ROOT / "scripts" / "build_extension.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# (what is put in, the file under extension, the text it replaces, what
# replaces it, the check the suite must fail by name)
PLANTS = [
    (
        "a site switched off keeps its daily read",
        "src/ui/options/tracking_ui.js",
        "turningOn || !YN_TRACKING_SYNC_SITES.includes(site)",
        "true",
        "switching a site off takes its daily read with it",
    ),
    (
        "a Civil Service Jobs switch that asks for no address",
        "src/ui/options/tracking_ui.js",
        '  civil_service: ["https://www.civilservicejobs.service.gov.uk/*"],\n',
        "",
        "its switch asks for the Civil Service Jobs address",
    ),
    (
        "a daily read that can be switched on while its site is off",
        "src/ui/options/tracking_ui.js",
        "btn.disabled = !(tracking.on && tracking.sites[site]);",
        "btn.disabled = !tracking.on;",
        "the master and the site on",
    ),
    (
        "a stopped notice that never goes",
        "src/common/read_notices/index.js",
        'if (typeof ynTrackingSyncOn === "function" && ynTrackingSyncOn(tracking, site)) return null;',
        "if (false) return null;",
        "is spent once its daily read is on again",
    ),
    (
        "an Undo that sends the wrong message",
        "src/common/read_notices/index.js",
        '{ type: "YN_READ_UNDO", id }',
        '{ type: "YN_UNDO", id }',
        "Undo sends YN_READ_UNDO with the notice's id",
    ),
    (
        "an Undo that goes even when nothing was taken back",
        "src/common/read_notices/index.js",
        "      if (answer.ok) {",
        "      if (true) {",
        "and the Undo is still offered, ready to press again",
    ),
    (
        "a notice drawn as markup",
        "src/common/read_notices/index.js",
        "text.textContent = notice.text;",
        "text.innerHTML = notice.text;",
        "a notice is drawn as text, never as markup",
    ),
    (
        "a page that never says the notices were seen",
        "src/common/read_notices/index.js",
        '{ type: "YN_READ_NOTICE_SEEN" }',
        '{ type: "YN_READ_NOTICES" }',
        "the worker is told the notices were seen",
    ),
    (
        "a disclosure that runs past one sentence",
        "options.html",
        "<span>Reads your applications page once a day and updates the tracker. Never clicks.</span>",
        "<span>Reads your applications page once a day and updates the tracker. Never clicks, never submits, never signs in for you, and never touches a page that is not your own applications page.</span>",
        "the legend under the job sites is the disclosure",
    ),
]


@needs_node
@pytest.mark.parametrize("plant", PLANTS, ids=[p[0] for p in PLANTS])
def test_a_planted_violation_is_refused_by_name(plant, tmp_path, monkeypatch):
    what, rel, old, new, failing_check = plant
    build = _build_script()
    assert build.ESBUILD.exists(), f"esbuild is not installed at {build.ESBUILD}"
    scratch = tmp_path / "extension"
    shutil.copytree(EXT, scratch)
    target = scratch / rel
    text = target.read_text(encoding="utf-8")
    assert old in text, f"{what}: the text to plant over is not in {rel}"
    target.write_text(text.replace(old, new, 1), encoding="utf-8", newline="\n")

    if rel.startswith("src/"):
        # esbuild writes each file's path, relative to where it runs, into the
        # bundle: building from the folder that holds the copy keeps every path
        # as it is in the real tree.
        monkeypatch.chdir(tmp_path)
        build.SRC = scratch
        build.ENTRIES_FILE = scratch / "src" / "entries.json"
        entries = build.load_entries()
        for shipped in ("options.js", "popup.js", "common/read_notices.js"):
            cfg = entries[shipped]
            built = build.build_one(cfg["entry"], cfg.get("node_exports", []))
            (scratch / shipped).write_text(built, encoding="utf-8", newline="\n")

    proc = _run_node({"YN_EXT_DIR": str(scratch)})
    failed = [line for line in proc.stdout.splitlines() if line.startswith("  FAIL")]
    assert proc.returncode != 0, f"{what}: the suite did not notice"
    assert any(failing_check in line for line in failed), (
        f"{what}: expected a failure naming {failing_check!r}, got: " + " | ".join(failed[:6])
    )

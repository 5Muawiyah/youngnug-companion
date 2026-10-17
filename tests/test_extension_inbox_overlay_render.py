"""The inbox verdict card's rendered shapes (run_inbox_overlay_render.mjs)
— the reason line is visible (not a hover-only title), one Undo tap sends
exactly one message and greys the row without removing it, and two moves
from one email get the two-column card while one move does not.
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "tests" / "ext_fixtures"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_inbox_overlay_card_renders_reason_undo_and_two_up_grid():
    proc = subprocess.run(
        ["node", str(FIXTURES / "run_inbox_overlay_render.mjs")],
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        timeout=120,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "run_inbox_overlay_render: all pass" in proc.stdout
    assert "FAIL" not in proc.stdout

"""scripts/check_readme.py holds the README's Install block to three Chrome steps, word for word and in order, and
the counts the README states in prose to scripts/readme_figures.json.

The block is checked as text, so each case changes the real README's text in memory and asks the same function
the script runs; nothing on disk is touched. A step that still names Developer mode but tells the reader to turn
it off must fail, which a check for the words alone let through. A count changed in the README but not in the
figures file, or in the figures file but not in the README, must fail too.
"""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("check_readme", REPO / "scripts" / "check_readme.py")
check_readme = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check_readme)

README = (REPO / "README.md").read_text(encoding="utf-8")
FIGURES = json.loads((REPO / "scripts" / "readme_figures.json").read_text(encoding="utf-8"))
ANALYSIS = (REPO / "docs" / "ANALYSIS.md").read_text(encoding="utf-8")


def _changed(old: str, new: str) -> str:
    assert old in README, f"the README no longer holds {old!r}, so this case tests nothing"
    return README.replace(old, new)


def test_the_install_block_as_it_stands_passes():
    assert check_readme.install_problems(README) == []


@pytest.mark.parametrize("wording", ["turn off Developer mode", "leave Developer mode off", "disable Developer mode"])
def test_a_step_that_does_not_switch_developer_mode_on_is_refused(wording):
    problems = check_readme.install_problems(_changed("turn on Developer mode", wording))
    assert len(problems) == 1, problems
    assert "'turn on Developer mode'" in problems[0] and "Developer mode switched on" in problems[0], problems


@pytest.mark.parametrize(
    "old, new, phrase",
    [
        ("chrome://extensions", "chrome://settings", "chrome://extensions"),
        ("Load unpacked", "Pack extension", "Load unpacked"),
    ],
)
def test_a_step_that_loses_its_address_or_its_load_unpacked_wording_is_refused(old, new, phrase):
    problems = check_readme.install_problems(_changed(old, new))
    assert len(problems) == 1 and repr(phrase) in problems[0], problems


def test_the_three_steps_out_of_order_are_refused():
    step = "Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**"
    swapped = "Open `chrome://extensions`, choose **Load unpacked**, turn on Developer mode"
    problems = check_readme.install_problems(_changed(step, swapped))
    assert len(problems) == 1 and "out of order" in problems[0] and "'Load unpacked'" in problems[0], problems


def test_the_counts_in_prose_as_they_stand_pass():
    assert check_readme.figure_problems(README, FIGURES, ANALYSIS) == []


@pytest.mark.parametrize("word", ["fourteen", "twelve", "14"])
def test_a_private_fixture_count_the_figures_file_does_not_hold_is_refused(word):
    readme = _changed("also read thirteen results-page", f"also read {word} results-page")
    problems = check_readme.figure_problems(readme, FIGURES)
    assert len(problems) == 1 and f"says {word} private results-page fixtures" in problems[0], problems


def test_a_figures_file_that_moved_without_the_readme_is_refused():
    moved = {**FIGURES, "private_results_page_fixtures": FIGURES["private_results_page_fixtures"] + 1}
    problems = check_readme.figure_problems(README, moved)
    assert len(problems) == 1 and "scripts/readme_figures.json says" in problems[0], problems


@pytest.mark.parametrize("label, key", check_readme.ANALYSIS_ROWS)
def test_an_analysis_row_that_disagrees_with_the_figures_file_is_refused(label, key):
    """The What was measured table once said 238 tests one click from a strip that said 487."""
    moved = {**FIGURES, key: FIGURES[key] + 1}
    problems = check_readme.figure_problems(README, moved, ANALYSIS)
    assert len(problems) == 1 and f"{label} says" in problems[0] and f"says {FIGURES[key] + 1}" in problems[0], problems


def test_an_analysis_table_without_the_tests_row_is_refused():
    analysis = ANALYSIS.replace("| Python tests |", "| Tests that ran |")
    assert analysis != ANALYSIS, "the ANALYSIS table no longer holds the Python tests row, so this case tests nothing"
    problems = check_readme.figure_problems(README, FIGURES, analysis)
    assert len(problems) == 1 and "'Python tests'" in problems[0], problems

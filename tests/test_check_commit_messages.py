"""scripts/check_commit_messages.py refuses a commit range that credits the work to anyone but its author,
and it fails closed: a git log that fails and a range that lists nothing are refusals too.

Each form is put together from pieces, so that this file does not carry one as a line of its own.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "check_commit_messages.py"

FORMS = {
    "a co-author trailer": "Co-" + "Authored-" + "By: Someone <someone@example.com>",
    "an assisted-by trailer": "Assisted-" + "by: A Tool <tool@example.com>",
    "a generated-with line with a link": "Generated " + "with [a tool](https://example.com/tool)",
    "a session trailer": "Tool-" + "Session: 0123abcd",
    "a phrase naming an assistant": "Written with an " + "A" + "I coding " + "assistant",
    "a no-reply address": "Signed <" + "no" + "reply@example.com>",
    "a model name": "Reviewed with " + "5-tpg"[::-1],
    "a second model name": "Built using " + "inimeG"[::-1] + " 2.5 Pro",
    "an editor name": "Pair-written in " + "rosruC"[::-1],
}

# The two names added to the hashed table after the first set, each with the kind its refusal gives.
ADDED_NAMES = {"inimeG": "a model name", "rosruC": "an AI vendor or tool name"}


def _git(cwd: Path, *args: str) -> str:
    done = subprocess.run(
        ["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", *args],
        cwd=cwd, check=True, capture_output=True, text=True, encoding="utf-8",
    )
    return done.stdout.strip()


def _check(cwd: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(SCRIPT), *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8",
    )


@pytest.fixture()
def repo(tmp_path):
    _git(tmp_path, "init", "-q")
    _git(tmp_path, "symbolic-ref", "HEAD", "refs/heads/main")
    _git(tmp_path, "commit", "-q", "--allow-empty", "-m", "base")
    return tmp_path, _git(tmp_path, "rev-parse", "HEAD")


def test_a_clean_range_passes(repo):
    cwd, base = repo
    _git(cwd, "commit", "-q", "--allow-empty", "-m", "A clean subject.\n\nBody line.\nAnother body line.")
    done = _check(cwd, f"{base}..HEAD")
    assert done.returncode == 0, done.stdout + done.stderr
    assert "1 commit(s)" in done.stdout


@pytest.mark.parametrize("name", sorted(FORMS))
def test_each_attribution_form_is_refused_and_its_line_is_named(repo, name):
    cwd, base = repo
    _git(cwd, "commit", "-q", "--allow-empty", "-m", f"A clean subject.\n\nBody line.\n{FORMS[name]}\nTail line.")
    done = _check(cwd, f"{base}..HEAD")
    assert done.returncode == 1, (name, done.stdout)
    assert "line 4:" in done.stdout, (name, done.stdout)
    assert "line 3:" not in done.stdout and "line 5:" not in done.stdout, (name, done.stdout)
    assert done.stdout.splitlines()[-1].startswith("commit-message check FAILED"), done.stdout


def test_an_empty_range_fails(repo):
    cwd, _ = repo
    done = _check(cwd, "HEAD..HEAD")
    assert done.returncode == 1
    assert "lists no commits" in done.stdout


def test_a_failing_git_log_fails(tmp_path):
    done = _check(tmp_path, "main..HEAD")
    assert done.returncode == 1, done.stdout + done.stderr
    assert "failed" in done.stdout


def test_stdin_mode_checks_one_message_and_refuses_an_empty_one():
    clean = subprocess.run([sys.executable, str(SCRIPT), "--stdin"], input="A clean subject.\n", capture_output=True, text=True)
    assert clean.returncode == 0, clean.stdout
    dirty = subprocess.run([sys.executable, str(SCRIPT), "--stdin"], input="Subject.\n\n" + FORMS["a session trailer"] + "\n",
                           capture_output=True, text=True)
    assert dirty.returncode == 1 and "line 3:" in dirty.stdout, dirty.stdout
    empty = subprocess.run([sys.executable, str(SCRIPT), "--stdin"], input="\n", capture_output=True, text=True)
    assert empty.returncode == 1


def test_no_argument_is_a_usage_error():
    done = subprocess.run([sys.executable, str(SCRIPT)], capture_output=True, text=True)
    assert done.returncode == 2


def _stdin_check(message: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(SCRIPT), "--stdin"], input=message, capture_output=True, text=True)


@pytest.mark.parametrize("piece", sorted(ADDED_NAMES))
def test_an_added_name_is_refused_in_any_case_and_the_refusal_names_what_it_is(piece):
    name = piece[::-1]
    for written in (name, name.lower(), name.upper()):
        done = _stdin_check(f"Subject.\n\nBody line.\nBuilt using {written} 2.5\nTail line.\n")
        assert done.returncode == 1, (written, done.stdout)
        assert "line 4:" in done.stdout, (written, done.stdout)
        assert f"{written!r} is {ADDED_NAMES[piece]}" in done.stdout, (written, done.stdout)
        assert "line 3:" not in done.stdout and "line 5:" not in done.stdout, (written, done.stdout)


@pytest.mark.parametrize("piece", sorted(ADDED_NAMES))
def test_a_word_that_only_contains_an_added_name_is_not_refused(piece):
    name = piece[::-1]
    for word in (name.lower() + "ly", name.lower()[:-1], "re" + name.lower()):
        done = _stdin_check(f"Subject.\n\nThe {word} pass is done.\n")
        assert done.returncode == 0, (word, done.stdout)

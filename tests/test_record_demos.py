"""The demo recorder reaches this machine and nothing else.

scripts/record_demos.py loads the built extension into headless Chromium and records fixture pages. A recording
must never touch a real site, so every request that is not for this machine is aborted. This pins the rule, and
then proves it on a real browser: a page that asks for an outside address is refused and the refusal is recorded.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("record_demos", REPO / "scripts" / "record_demos.py")
record_demos = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(record_demos)


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1:8000/api/me",
        "http://localhost:5173/",
        "http://[::1]:9000/x",
        "chrome-extension://abcdefghijklmnopabcdefghijklmnop/popup.html",
        "about:blank",
        "data:text/plain,hello",
    ],
)
def test_this_machine_is_allowed(url):
    assert record_demos.allow_request(url)


@pytest.mark.parametrize(
    "url",
    [
        "https://www.linkedin.com/jobs/view/1",
        "https://youngnug.com/api/me",
        "http://example.com/",
        "http://127.0.0.1.example.com/",
        "https://localhost.evil.test/",
        "http://192.168.1.10/",
        "ftp://127.0.0.1/",
    ],
)
def test_any_other_origin_is_refused(url):
    assert not record_demos.allow_request(url)


def test_a_real_browser_aborts_an_outside_request_and_records_it():
    from playwright.sync_api import sync_playwright

    aborted: list[str] = []
    fixtures, port = record_demos.serve_fixtures()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ctx = browser.new_context()
            record_demos.install_guard(ctx, aborted)
            page = ctx.new_page()
            # a fixture page on this machine loads
            page.goto(f"http://127.0.0.1:{port}/plain_form.html")
            assert page.title().startswith("Apply")
            # a request to anywhere else is aborted before it leaves the machine
            result = page.evaluate(
                "() => fetch('http://outside.invalid/track').then(() => 'reached', () => 'refused')"
            )
            browser.close()
    finally:
        fixtures.shutdown()
    assert result == "refused"
    assert aborted == ["http://outside.invalid/track"]


def test_the_browser_resolves_no_outside_host():
    """The request guard sees page requests only; the resolver fence also holds the extension's own worker."""
    args = record_demos.chromium_args(Path("ext"))
    assert record_demos.RESOLVER_FENCE in args
    assert record_demos.RESOLVER_FENCE.startswith("--host-resolver-rules=MAP * ~NOTFOUND")
    assert "EXCLUDE localhost" in record_demos.RESOLVER_FENCE and "EXCLUDE 127.0.0.1" in record_demos.RESOLVER_FENCE


@pytest.mark.parametrize(
    "api, app",
    [
        ("https://youngnug.com", "http://127.0.0.1:5173"),
        ("http://127.0.0.1:8100", "https://youngnug.com"),
        ("http://192.168.1.10:8100", "http://127.0.0.1:5173"),
    ],
)
def test_the_track_scenario_records_against_this_machine_only(monkeypatch, api, app):
    for name in ("T_TOKEN", "T_SESSION", "T_CSRF"):
        monkeypatch.setenv(name, "x")
    with pytest.raises(SystemExit, match="this machine only"):
        record_demos.record_track(api, app, "T_TOKEN", "T_SESSION", "T_CSRF", Path("unused.gif"), Path("ext"))


def test_the_track_scenario_needs_the_demo_accounts_three_values(monkeypatch):
    monkeypatch.setenv("T_TOKEN", "x")
    monkeypatch.delenv("T_SESSION", raising=False)
    monkeypatch.setenv("T_CSRF", "x")
    with pytest.raises(SystemExit, match="invented"):
        record_demos.record_track("http://127.0.0.1:8100", "http://127.0.0.1:5173", "T_TOKEN", "T_SESSION", "T_CSRF",
                                  Path("unused.gif"), Path("ext"))

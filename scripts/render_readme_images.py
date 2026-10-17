"""Render the README's images from one figures file.

  python scripts/render_readme_images.py            -> docs/img/*.png and docs/img/icons/*.svg
  python scripts/render_readme_images.py --check    -> compare the figures file with this repository

The brand art (banner, at-a-glance strip, process strip, how-it-works diagram,
social preview) is drawn in HTML under scripts/readme_art/ in the YoungNug
brand fonts, which are self-hosted in scripts/readme_art/fonts/. GitHub shows a
README image through an <img> tag, which never loads a web font, so the art is
exported as PNG at twice the size rather than as SVG text that would fall back
to a system font. Each image is rendered light and dark; the README serves the
pair through <picture> and prefers-color-scheme.

Every number in the strip comes from scripts/readme_figures.json. At each
release, edit that file (or run --check to see what the repository now says),
then run this script again; nothing else holds a figure.

Needs Playwright with Chromium (the same as the test suite).
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "scripts" / "readme_art"
OUT = ROOT / "docs" / "img"
FIGURES = ROOT / "scripts" / "readme_figures.json"

# name, template, scale, themes, output name pattern
IMAGES = [
    ("banner", "banner.html", 2, ("light", "dark"), "banner-{theme}.png"),
    ("strip", "strip.html", 2, ("light", "dark"), "strip-{theme}.png"),
    ("process", "process.html", 2, ("light", "dark"), "process-{theme}.png"),
    ("diagram", "diagram.html", 2, ("light", "dark"), "architecture-{theme}.png"),
    ("track", "track_placeholder.html", 1, ("light", "dark"), "track-placeholder-{theme}.png"),
    ("social", "social.html", 1, ("light",), "social-preview.png"),
]

# The small feature icons: 24-unit stroke paths, drawn at stroke 1.6 like the product's own.
ICONS = {
    "capture": '<path d="M7 3h10a1 1 0 0 1 1 1v17l-6-4-6 4V4a1 1 0 0 1 1-1z"/>',
    "fill": '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
    "review": '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.3 1.3L7 5M3.5 12l1.3 1.3L7 11M3.5 18l1.3 1.3L7 17"/>',
    "track": '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8 18h5a4 4 0 0 0 0-8h-2a4 4 0 0 1 0-8h5"/>',
    "stop": '<path d="M12 3v8"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/>',
    "never-submit": '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    "never-captcha": '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z"/><path d="M9.5 12.5l1.8 1.8 3.4-3.6"/>',
    "never-write": '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    "never-email": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5L12 13l8.5-6.5"/>',
    "never-watch": '<rect x="2.5" y="7" width="19" height="10" rx="5"/><circle cx="7.5" cy="12" r="2.6"/>',
    "never-ask": '<path d="M4 4h16v12H8l-4 4V4z"/><path d="M9 9.5h6M9 12.5h4"/>',
}
ICON_THEMES = {"light": {"chip": "#effbf5", "stroke": "#0b8160"}, "dark": {"chip": "#12261e", "stroke": "#5ccfa5"}}


def load_figures() -> dict:
    figures = json.loads(FIGURES.read_text(encoding="utf-8"))
    figures["repo"] = repo_address()
    return figures


def repo_address() -> str:
    """The repository's own address as it is written on the social preview, read from the git remote."""
    out = subprocess.run(["git", "-C", str(ROOT), "remote", "get-url", "origin"], capture_output=True, text=True)
    url = out.stdout.strip()
    m = re.search(r"github\.com[:/](.+?)(?:\.git)?$", url)
    if out.returncode or not m:
        raise SystemExit("cannot read the github address from the origin remote; set it with git remote add origin")
    return "github.com/" + m.group(1)


def fill(template: str, figures: dict) -> str:
    def sub(m: re.Match) -> str:
        key = m.group(1)
        if key not in figures:
            raise SystemExit(f"readme_figures.json has no value for {{{{{key}}}}}")
        return str(figures[key])

    return re.sub(r"\{\{(\w+)\}\}", sub, template)


def icon_svg(name: str, theme: str) -> str:
    t = ICON_THEMES[theme]
    paths = ICONS[name]
    stroke = f'fill="none" stroke="{t["stroke"]}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"'
    if name.startswith("never-"):
        return (f'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" role="img" '
                f'aria-label="{name.replace("-", " ")} icon"><g {stroke}>{paths}</g></svg>\n')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40" role="img" '
            f'aria-label="{name} icon"><rect width="40" height="40" rx="10" fill="{t["chip"]}"/>'
            f'<g transform="translate(8 8) scale(1)" {stroke}>{paths}</g></svg>\n')


def write_icons() -> list[Path]:
    d = OUT / "icons"
    d.mkdir(parents=True, exist_ok=True)
    written = []
    for name in ICONS:
        for theme in ICON_THEMES:
            p = d / f"{name}-{theme}.svg"
            p.write_text(icon_svg(name, theme), encoding="utf-8", newline="\n")
            written.append(p)
    return written


def render(only: str | None) -> list[Path]:
    from playwright.sync_api import sync_playwright

    figures = load_figures()
    written: list[Path] = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for name, template, scale, themes, pattern in IMAGES:
            if only and only != name:
                continue
            html = fill((ART / template).read_text(encoding="utf-8"), figures)
            tmp = ART / f"_render_{name}.html"  # beside the fonts so relative urls resolve
            tmp.write_text(html, encoding="utf-8", newline="\n")
            try:
                ctx = browser.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=scale)
                page = ctx.new_page()
                page.goto(tmp.as_uri())
                for theme in themes:
                    page.evaluate("t => { document.documentElement.dataset.theme = t; }", theme)
                    ok = page.evaluate(
                        "async () => { await Promise.all([document.fonts.load('700 20px \"Bricolage Grotesque\"'), "
                        "document.fonts.load('400 16px Inter')]); await document.fonts.ready; "
                        "return document.fonts.check('700 20px \"Bricolage Grotesque\"') && document.fonts.check('400 16px Inter'); }"
                    )
                    if not ok:
                        raise SystemExit("the brand fonts did not load; check scripts/readme_art/fonts/")
                    path = OUT / pattern.format(theme=theme)
                    page.locator("#art").screenshot(path=str(path))
                    written.append(path)
                ctx.close()
            finally:
                tmp.unlink(missing_ok=True)
        browser.close()
    return written


# ---- the check ---------------------------------------------------------------

def repo_figures() -> dict:
    adapters_doc = (ROOT / "docs" / "ADAPTERS.md").read_text(encoding="utf-8")
    m = re.search(r"(\d+) system adapters", adapters_doc)
    adapters = int(m.group(1)) if m else None
    serp = (ROOT / "extension" / "src" / "ui" / "capture" / "serp_more_b.js").read_text(encoding="utf-8")
    body = re.search(r"function ynSerpJobs\(\) \{(.*?)\n\}", serp, re.S)
    job_sites = len(re.findall(r"yn\w+SerpJobs\(\)", body.group(1))) if body else None
    notices = (ROOT / "NOTICES.md").read_text(encoding="utf-8")
    projects = len(re.findall(r"^## .+\(.+\)\s*$", notices, re.M))
    manifest = json.loads((ROOT / "extension" / "manifest.json").read_text(encoding="utf-8"))
    return {"adapters": adapters, "job_sites": job_sites, "projects": projects, "version": manifest["version"]}


def check() -> int:
    stated = load_figures()
    actual = repo_figures()
    bad = 0
    for key, value in actual.items():
        same = str(stated.get(key)) == str(value)
        bad += not same
        print(f"{'ok  ' if same else 'DIFF'} {key}: figures file {stated.get(key)!r}, repository {value!r}")
    print(f"tests: figures file {stated.get('tests')!r} (take it from a full pytest run; it cannot be derived here)")
    return 1 if bad else 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="compare the figures file with the repository and exit")
    ap.add_argument("--only", choices=[i[0] for i in IMAGES], help="render one image only")
    ap.add_argument("--no-icons", action="store_true")
    a = ap.parse_args()
    if a.check:
        return check()
    OUT.mkdir(parents=True, exist_ok=True)
    written = [] if a.no_icons or a.only else write_icons()
    written += render(a.only)
    for p in written:
        print(f"{p.relative_to(ROOT).as_posix()}  {p.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Check the README and the docs before a release.

  python scripts/check_readme.py [--external]

Refuses, with the file and line:
  * a local link or image whose target does not exist (and a #anchor that names no heading);
  * an image with no alt text;
  * an em-dash in README.md;
  * a figure in the strip's alt text that disagrees with scripts/readme_figures.json;
  * a count stated in prose that disagrees with scripts/readme_figures.json: the private tests' results-page
    fixtures in README.md, and the adapters, job sites and Python tests rows of docs/ANALYSIS.md's What was measured;
  * a machine path (a drive letter or a home folder) in README.md or docs/;
  * an Install block that no longer matches the tree: a path it names that does not exist (or sits in a folder a
    clone does not have), an npm script that package.json lacks, a version that is not extension/manifest.json's, a
    Load unpacked step that names no folder holding a manifest.json, or Chrome steps that are not word for word the
    three it holds them to (the chrome://extensions address, Developer mode switched on, Load unpacked, in that order).

--external also asks each https link for its status (HEAD, ten seconds each) and reports
any that fails; it is off by default because it needs the network.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILES = [ROOT / "README.md", *sorted((ROOT / "docs").glob("*.md"))]
MACHINE_PATH = re.compile(r"[A-Za-z]:\\(?:Users|Jobs)\\|[A-Za-z]:/(?:Users|Jobs)/|/home/[a-z]+/|/Users/[A-Za-z]+/")


def slug(heading: str) -> str:
    h = re.sub(r"[`*_]", "", heading.strip().lower())
    h = re.sub(r"[^\w\- ]", "", h)
    return h.replace(" ", "-")


def anchors(path: Path) -> set[str]:
    return {slug(m.group(1)) for m in re.finditer(r"^#{1,6}\s+(.+?)\s*$", path.read_text(encoding="utf-8"), re.M)}


def targets(text: str):
    """Yield (line, kind, target) for every markdown or html link and image."""
    for n, line in enumerate(text.split("\n"), 1):
        for m in re.finditer(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)", line):
            yield n, "img" if m.group(0).startswith("!") else "link", m.group(1)
        for m in re.finditer(r"""(?:href|src)=["']([^"']+)["']""", line):
            yield n, "html", m.group(1)
        for m in re.finditer(r"""srcset=["']([^"']+)["']""", line):
            yield n, "html", m.group(1).split()[0]


INSTALL_SUMMARY = "<summary><b>Install, build and test</b></summary>"
# The three Chrome steps, word for word and in the order Chrome shows them: open the page, switch Developer mode on,
# choose Load unpacked. Finding the words somewhere in the block is not enough: "turn off Developer mode" has them.
CHROME_STEPS = (
    ("the chrome://extensions address", "chrome://extensions"),
    ("Developer mode switched on", "turn on Developer mode"),
    ("the Load unpacked step", "Load unpacked"),
)
# Folders a clone does not have: the build writes dist/, an install writes node_modules/, a venv is one person's own.
NOT_IN_A_CLONE = ("dist/", "node_modules/", ".venv/")
# The build output the block may name, as scripts/build_extension.py names it (DIST = ROOT / "dist" / "extension").
BUILD_OUTPUTS = {"dist", "dist/extension"}
FILE_SUFFIXES = (".py", ".json", ".txt", ".md", ".mjs", ".js", ".html", ".css", ".yml", ".yaml", ".toml", ".lock")


def install_block(lines: list[str]):
    """(number of the first line after the summary, the lines of the Install block), or None."""
    start = next((i for i, line in enumerate(lines) if INSTALL_SUMMARY in line), None)
    if start is None:
        return None
    end = next((i for i in range(start + 1, len(lines)) if lines[i].strip() == "</details>"), len(lines))
    return start + 2, lines[start + 1:end]


def path_tokens(block: list[str], first: int):
    """(line, token) for each path the block names: a backticked or code-fenced token with a slash or a file suffix."""
    fenced = False
    for n, line in enumerate(block, first):
        if line.strip().startswith("```"):
            fenced = not fenced
            continue
        for tok in (line.split() if fenced else re.findall(r"`([^`]+)`", line)):
            if "://" in tok or tok.startswith(("-", "<")) or " " in tok:
                continue
            if "/" in tok or tok.endswith(FILE_SUFFIXES):
                yield n, tok


def install_problems(text: str) -> list[str]:
    """Hold the Install block to the tree, so a step changed in the README but not in the repository is refused."""
    found = install_block(text.split("\n"))
    if found is None:
        return [f"README.md: the Install block ({INSTALL_SUMMARY}) is missing"]
    first, block = found
    body = "\n".join(block)
    scripts = json.loads((ROOT / "package.json").read_text(encoding="utf-8")).get("scripts", {})
    version = json.loads((ROOT / "extension" / "manifest.json").read_text(encoding="utf-8"))["version"]
    build_script = (ROOT / "scripts" / "build_extension.py").read_text(encoding="utf-8")
    problems: list[str] = []
    for n, tok in path_tokens(block, first):
        if tok.rstrip("/") in BUILD_OUTPUTS:
            if 'ROOT / "dist"' not in build_script:
                problems.append(f"README.md:{n}: Install: {tok} is not where scripts/build_extension.py writes")
        elif tok.startswith(NOT_IN_A_CLONE):
            problems.append(f"README.md:{n}: Install: {tok} is inside a folder a clone does not have")
        elif not (ROOT / tok.rstrip("/")).exists():
            problems.append(f"README.md:{n}: Install: {tok} does not exist in this repository")
    for n, line in enumerate(block, first):
        for m in re.finditer(r"\bnpm run ([\w:.-]+)", line):
            if m.group(1) not in scripts:
                problems.append(f"README.md:{n}: Install: npm run {m.group(1)} is not a script in package.json")
        for m in re.finditer(r"\bnpm (test|start)\b", line):
            if m.group(1) not in scripts:
                problems.append(f"README.md:{n}: Install: npm {m.group(1)} is not a script in package.json")
        for m in re.finditer(r"(?<![\d.])v?(\d+\.\d+\.\d+)(?![\d.])", line):
            if m.group(1) != version:
                problems.append(f"README.md:{n}: Install: names version {m.group(1)}, extension/manifest.json says {version}")
    after = -1
    for label, phrase in CHROME_STEPS:
        where = body.find(phrase)
        if where < 0:
            problems.append(f"README.md:{first}: Install: the Chrome steps no longer say {phrase!r} ({label})")
            continue
        n = first + body.count("\n", 0, where)
        if where < after:
            problems.append(f"README.md:{n}: Install: the Chrome steps say {phrase!r} out of order ({label})")
        after = max(after, where)
    step = next(((n, line) for n, line in enumerate(block, first) if "Load unpacked" in line), None)
    if step:
        n, line = step
        folders = [t for t in re.findall(r"`([^`]+)`", line) if t.endswith("/") and "://" not in t]
        if not any((ROOT / f / "manifest.json").is_file() for f in folders):
            problems.append(f"README.md:{n}: Install: the Load unpacked step names no folder that holds a manifest.json")
    return problems


NUMBER_WORDS = ("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen "
                "seventeen eighteen nineteen twenty").split()
PRIVATE_FIXTURES = re.compile(r"the private tests also read (\w+) results-page fixtures")
# The rows of docs/ANALYSIS.md's What was measured table that repeat a figure of the strip, and the figures file key.
ANALYSIS_ROWS = (
    ("Application systems with a dedicated adapter", "adapters"),
    ("Job sites with a results-page reader", "job_sites"),
    ("Python tests", "tests"),
)


def says(word: str, value: int) -> bool:
    """True when the prose word (a numeral or a number written out) is the value."""
    return word == str(value) or (0 <= value < len(NUMBER_WORDS) and word.lower() == NUMBER_WORDS[value])


def figure_problems(readme: str, fig: dict, analysis: str | None = None) -> list[str]:
    """Hold the counts stated in prose to scripts/readme_figures.json, so a count changed in one place only is refused.

    The private tests' results-page fixtures cannot be counted from this repository, so the figures file records the
    count, and the README must say the same number. docs/ANALYSIS.md's What was measured table repeats three of the
    strip's figures (ANALYSIS_ROWS); each of those rows must open with the figures file's value."""
    problems: list[str] = []
    want = fig.get("private_results_page_fixtures")
    m = PRIVATE_FIXTURES.search(readme)
    if not isinstance(want, int):
        problems.append("scripts/readme_figures.json: private_results_page_fixtures is missing or not a whole number")
    elif not m:
        problems.append("README.md: the private tests' results-page fixture count is missing "
                        f"(expected {PRIVATE_FIXTURES.pattern!r})")
    elif not says(m.group(1), want):
        n = readme.count("\n", 0, m.start()) + 1
        problems.append(f"README.md:{n}: says {m.group(1)} private results-page fixtures, "
                        f"scripts/readme_figures.json says {want}")
    if analysis is not None:
        for label, key in ANALYSIS_ROWS:
            row = re.search(rf"^\|\s*{re.escape(label)}\s*\|\s*([^|\n]*?)\s*\|", analysis, re.M)
            if not row:
                problems.append(f"docs/ANALYSIS.md: What was measured has no {label!r} row")
            elif not re.match(rf"{fig[key]}(?![\d,.])", row.group(1)):
                n = analysis.count("\n", 0, row.start()) + 1
                problems.append(f"docs/ANALYSIS.md:{n}: {label} says {row.group(1)!r}, "
                                f"scripts/readme_figures.json says {fig[key]}")
    return problems


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--external", action="store_true")
    a = ap.parse_args()
    problems: list[str] = []
    externals: dict[str, str] = {}
    n_local = 0
    for f in FILES:
        text = f.read_text(encoding="utf-8")
        rel = f.relative_to(ROOT).as_posix()
        for n, kind, t in targets(text):
            if t.startswith(("http://", "https://")):
                externals.setdefault(t, f"{rel}:{n}")
                continue
            if t.startswith(("mailto:", "data:")):
                continue
            path_part, _, frag = t.partition("#")
            base = f.parent
            dest = f if not path_part else (base / path_part).resolve()
            n_local += 1
            if not dest.exists():
                problems.append(f"{rel}:{n}: {kind} target does not exist: {t}")
            elif frag and dest.suffix == ".md" and slug(frag) not in anchors(dest):
                problems.append(f"{rel}:{n}: no heading for the anchor #{frag} in {dest.name}")
        for n, line in enumerate(text.split("\n"), 1):
            for m in re.finditer(r"<img\b[^>]*>", line):
                alt = re.search(r"""\balt=["']([^"']*)["']""", m.group(0))
                if alt is None or not alt.group(1).strip():
                    problems.append(f"{rel}:{n}: image without alt text: {m.group(0)[:80]}")
            for m in re.finditer(r"!\[([^\]]*)\]\(", line):
                if not m.group(1).strip():
                    problems.append(f"{rel}:{n}: markdown image without alt text")
            if MACHINE_PATH.search(line):
                problems.append(f"{rel}:{n}: a machine path")
            if rel == "README.md" and "—" in line:
                problems.append(f"{rel}:{n}: an em-dash")
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    fig = json.loads((ROOT / "scripts" / "readme_figures.json").read_text(encoding="utf-8"))
    m = re.search(r'alt="([^"]*tests in CI[^"]*)"', readme)
    if not m:
        problems.append("README.md: the strip's alt text is missing")
    else:
        for key, label in (("adapters", "adapters for"), ("job_sites", "job sites with"), ("projects", "open-source projects"),
                           ("tests", "tests in CI")):
            if not re.search(rf"\b{fig[key]}\s+{label}", m.group(1)):
                problems.append(f"README.md: the strip's alt text does not say {fig[key]} {label} (scripts/readme_figures.json)")
        if f"v{fig['version']}" not in m.group(1):
            problems.append(f"README.md: the strip's alt text does not say v{fig['version']}")
    problems += figure_problems(readme, fig, (ROOT / "docs" / "ANALYSIS.md").read_text(encoding="utf-8"))
    problems += install_problems(readme)
    if a.external:
        for url, where in externals.items():
            try:
                req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "readme-check"})
                with urllib.request.urlopen(req, timeout=10) as r:
                    status = r.status
            except Exception as e:  # network and HTTP errors both count
                status = getattr(e, "code", str(e)[:40])
            if status != 200:
                problems.append(f"{where}: {url} answered {status}")
    print(f"checked {len(FILES)} files, {n_local} local targets, {len(externals)} external links"
          f"{' (asked)' if a.external else ' (not asked)'}")
    for p in problems:
        print("  -", p)
    print("README CHECK", "FAILED" if problems else "OK")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())

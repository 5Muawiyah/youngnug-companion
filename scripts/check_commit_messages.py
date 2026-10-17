"""Refuse a commit range whose messages credit the work to anyone but its author.

    python scripts/check_commit_messages.py main..n111-public
    python scripts/check_commit_messages.py origin/main..main
    python scripts/check_commit_messages.py --stdin            # one message on stdin

Exit 0 only when git log answered, the range holds at least one commit, and no message carries a form below.
Exit 1 when git log fails (not a repository, a revision that does not exist), when the range is empty (a range
that lists nothing checks nothing), or when a message carries a form; each refusal names the commit and the line.
Exit 2 on a usage error.

Forms refused, wherever they appear in a message:
  1. a trailer that credits a second author or a tool: co-author, co-developer, assisted-by, generated-by,
     written-by, authored-by or created-by, in any case;
  2. a "generated", "written", "created" or "made" line, "with" or "by", that carries a link;
  3. a session trailer (<Something>-Session:);
  4. a phrase naming an AI assistant, agent, tool or model, or a coding assistant, with or without a link;
  5. a no-reply address of the kind a tool appends to a trailer;
  6. a model, tool or assistant-skill name, matched against keyed hashes so that this file names none of them.
"""

from __future__ import annotations

import hashlib
import re
import subprocess
import sys
from functools import lru_cache

TRAILER = re.compile(r"^\s*(?:co-?author(?:ed)?|co-?developed|assisted|generated|written|authored|created)[-\s]?by\s*:", re.I)
LINKED = re.compile(r"\b(?:generated|written|created|made)\s+(?:with|by)\b.*(?:\[[^\]]+\]\(|https?://)", re.I)
SESSION = re.compile(r"^\s*[A-Za-z][A-Za-z0-9]*-session\s*:", re.I)
AI_PHRASE = re.compile(
    r"\b(?:AI|LLM|artificial intelligence)[\s-]+(?:coding\s+|powered\s+)?"
    r"(?:assistant|agent|tool|model|generated|assisted|written|authored)\b"
    r"|\bcoding (?:assistant|agent)\b",
    re.I,
)
NO_REPLY = re.compile(r"\bno-?reply@", re.I)

# The names, as keyed hashes of the lower-cased term. A term written as one identifier is matched segment by
# segment (a hyphen, an underscore and a dot read as the same joint); a term written as separate words is matched
# word by word. A hash in PREFIXES says a longer term may start at that word.
SALT = b"repo-hygiene-2026"

JOINED = {
    "0c197a447477de14": "a model name",
    "11ae7a9d569edbe6": "a model name",
    "1b9c6e7c3235475f": "an internal tooling reference",
    "26d0886718bb117e": "an AI vendor or tool name",
    "29662c80739647b4": "an internal tooling reference",
    "2a68b413ba1f6829": "an AI vendor or tool name",
    "33e2ab2f07c6f36f": "an assistant skill name",
    "3b42f71d82a113cd": "an assistant skill name",
    "5533cd1481db8e00": "a model name",
    "69c5e69cf5389d6c": "an internal tooling reference",
    "6d6d71dc6c13ee00": "a model name",
    "6fe626281847a91e": "an AI vendor or tool name",
    "7964e57c483902a2": "an assistant skill name",
    "8081bde8f2ce92db": "an assistant skill name",
    "8558d0ea0fc83b6b": "an internal tooling reference",
    "8a2e3721b186d441": "an AI vendor or tool name",
    "8df47ad0e6c7b358": "an AI vendor or tool name",
    "9286ca1a2ae109d0": "a model name",
    "96f591295ff88a13": "a model name",
    "9826b6ab11c449eb": "an assistant skill name",
    "a053aa020159bdec": "an internal tooling reference",
    "a540a8b51376643a": "an internal tooling reference",
    "aea3aab2866b2c6d": "an internal tooling reference",
    "c308d1f10971bccc": "a model name",
    "d3ec1049d53e69f5": "an AI vendor or tool name",
    "d896280d9d358f66": "an assistant skill name",
    "dbfc8f7ee6548175": "a model name",
    "fb6a8be08956dd35": "a model name",
    "feb7fc80d3f5e514": "a model name",
}

SPACED = {
    "10da63eb189657c6": "an internal tooling reference",
    "35e836bd819f1330": "an internal tooling reference",
    "6eca73d9d4b4ff57": "an internal tooling reference",
}

PREFIXES = {
    "26d0886718bb117e",
    "36658369f1eacef3",
    "42425a0cb62bcaaf",
    "558041d446883319",
    "5e9b75e912492755",
    "785a44c5d42f8c25",
    "8192af26502271d2",
    "b8aa48a0e8f43970",
    "c1cb2cb2175c5995",
    "d15edd47a8ba2790",
    "fcaacdbb3306d172",
}
MAX_JOINED_PARTS = 4
MAX_SPACED_WORDS = 3
RUN = re.compile(r"[A-Za-z0-9]+")
JOINTS = "-_."


@lru_cache(maxsize=None)
def digest(term: str) -> str:
    return hashlib.blake2s(term.encode(), key=SALT, digest_size=8).hexdigest()


def named_terms(line: str) -> list[tuple[str, str]]:
    """(the text as written, what it is) for each model, tool or assistant-skill name in one line."""
    found: list[tuple[str, str]] = []
    runs = list(RUN.finditer(line))

    def gap(j: int) -> str:
        return line[runs[j - 1].end():runs[j].start()]

    for i, run in enumerate(runs):
        word = run.group(0).lower()
        first = digest(word)
        why = JOINED.get(first)
        if why:
            found.append((run.group(0), why))
        if first not in PREFIXES:
            continue
        parts = [word]
        for j in range(i + 1, min(i + MAX_JOINED_PARTS, len(runs))):
            between = gap(j)
            if not between or any(c not in JOINTS for c in between):
                break
            parts.append(runs[j].group(0).lower())
            why = JOINED.get(digest("-".join(parts)))
            if why:
                found.append((line[run.start():runs[j].end()], why))
        words = [word]
        for j in range(i + 1, min(i + MAX_SPACED_WORDS, len(runs))):
            between = gap(j)
            if not between or between.strip():
                break
            words.append(runs[j].group(0).lower())
            why = SPACED.get(digest(" ".join(words)))
            if why:
                found.append((line[run.start():runs[j].end()], why))
    return found


def refusals(message: str) -> list[str]:
    """Every reason this message is refused, one line each; empty when it is clean."""
    out: list[str] = []
    for n, line in enumerate(message.splitlines(), 1):
        shown = line.strip()[:100]
        if TRAILER.match(line):
            out.append(f"line {n}: a trailer crediting a second author or a tool: {shown}")
        if LINKED.search(line):
            out.append(f"line {n}: a generated-with or written-by line carrying a link: {shown}")
        if SESSION.match(line):
            out.append(f"line {n}: a session trailer: {shown}")
        if AI_PHRASE.search(line):
            out.append(f"line {n}: a phrase naming an AI assistant, agent, tool or model: {shown}")
        if NO_REPLY.search(line):
            out.append(f"line {n}: a no-reply address: {shown}")
        for text, why in named_terms(line):
            out.append(f"line {n}: {text!r} is {why}: {shown}")
    return out


def messages_in(spec: str):
    """([(sha, message)], "") from git log, or (None, why) when git log fails."""
    proc = subprocess.run(["git", "log", "--reverse", "--format=%H%x1f%B%x1e", spec], capture_output=True)
    if proc.returncode != 0:
        return None, proc.stderr.decode("utf-8", "replace").strip()
    pairs = []
    for record in proc.stdout.decode("utf-8", "replace").split("\x1e"):
        record = record.lstrip("\n")
        if record.strip():
            sha, _, body = record.partition("\x1f")
            pairs.append((sha.strip(), body))
    return pairs, ""


def main(argv: list[str]) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    if argv == ["--stdin"]:
        message = sys.stdin.read()
        if not message.strip():
            print("commit-message check FAILED: the message on stdin is empty, so there is nothing to check")
            return 1
        pairs, label = [("stdin", message)], "stdin"
    elif len(argv) == 1 and not argv[0].startswith("-"):
        label = argv[0]
        pairs, why = messages_in(label)
        if pairs is None:
            print(f"commit-message check FAILED: git log {label} failed: {why}")
            return 1
        if not pairs:
            print(f"commit-message check FAILED: {label} lists no commits, so there is nothing to check")
            return 1
    else:
        print("usage: check_commit_messages.py <rev-range> | --stdin", file=sys.stderr)
        return 2
    bad = 0
    for sha, body in pairs:
        for reason in refusals(body):
            print(f"REFUSED {sha[:7]} {reason}")
            bad += 1
    if bad:
        print(f"commit-message check FAILED: {bad} refusal(s) across {len(pairs)} commit(s) in {label}")
        return 1
    print(f"commit-message check OK: {len(pairs)} commit(s) in {label}, no attribution line")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

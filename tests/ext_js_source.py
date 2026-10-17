"""Reading the extension's JavaScript source from Python tests.

The static checks over extension/src need to look at code and not at
comments, and a comment can say anything: it can name a message, a call that
is refused, or show an example. `blank_comments` takes the comments out and
leaves everything else, byte for byte, in the same place, so a line number
found in its output is the line number in the file.
"""

from __future__ import annotations

import re

_REGEX_FOLLOWS = set("(,=:[!&|?{};+-*%<>~^")
_REGEX_KEYWORDS = {"return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "yield", "await"}


def blank_comments(source: str) -> str:
    """`source` with every comment replaced by spaces. Newlines are kept, so a
    line number still points at the right line. Strings, template literals and
    regular-expression literals are copied through whole, so the `//` inside
    "https://..." is not taken for a comment, and a use inside a string is
    still seen (the safe direction)."""
    out: list[str] = []
    i, n = 0, len(source)

    def regex_may_start() -> bool:
        tail = "".join(out).rstrip()
        if not tail or tail[-1] in _REGEX_FOLLOWS:
            return True
        word = re.search(r"[A-Za-z_$][\w$]*$", tail)
        return bool(word) and word.group(0) in _REGEX_KEYWORDS

    while i < n:
        c = source[i]
        two = source[i : i + 2]
        if two == "//":
            j = source.find("\n", i)
            j = n if j < 0 else j
            out.append(" " * (j - i))
            i = j
        elif two == "/*":
            j = source.find("*/", i + 2)
            j = n if j < 0 else j + 2
            out.append(re.sub(r"[^\n]", " ", source[i:j]))
            i = j
        elif c in "\"'":
            j = i + 1
            while j < n and source[j] not in (c, "\n"):
                j += 2 if source[j] == "\\" else 1
            out.append(source[i : j + 1])
            i = j + 1
        elif c == "`":
            j = i + 1
            while j < n and source[j] != "`":
                j += 2 if source[j] == "\\" else 1
            out.append(source[i : j + 1])
            i = j + 1
        elif c == "/" and regex_may_start():
            j, in_class = i + 1, False
            while j < n and source[j] != "\n":
                ch = source[j]
                if ch == "\\":
                    j += 2
                    continue
                if ch == "[":
                    in_class = True
                elif ch == "]":
                    in_class = False
                elif ch == "/" and not in_class:
                    break
                j += 1
            out.append(source[i : j + 1])
            i = j + 1
        elif c == "\\":
            out.append(source[i : i + 2])
            i += 2
        else:
            out.append(c)
            i += 1
    return "".join(out)

"""Product documents the writer may use: cleaned files in one folder, picked by keyword."""

import os
import re
import unicodedata

MAX_CHARS = 12000
KEYWORD_PREFIX = "Từ khóa:"


def fold(text: str) -> str:
    """Lowercase, no accents, single spaces: "Băng dính" and "bang dinh" compare equal."""
    text = text.replace("đ", "d").replace("Đ", "d")
    decomposed = unicodedata.normalize("NFD", text)
    plain = "".join(c for c in decomposed if unicodedata.category(c) != "Mn")
    return " ".join(plain.casefold().split())


def read_file(path: str) -> tuple[list[str], str] | None:
    """Keywords and body of one file, or None when the file cannot be used."""
    try:
        raw = open(path, encoding="utf-8-sig").read()
    except (UnicodeDecodeError, OSError):
        return None
    first, _, rest = raw.partition("\n")
    first = first.strip()
    if not first.startswith(KEYWORD_PREFIX):
        return None
    keywords = [fold(k) for k in first[len(KEYWORD_PREFIX):].split(",")]
    return [k for k in keywords if k], rest.strip()


def matches(keyword: str, query: str) -> bool:
    return re.search(rf"(?<!\w){re.escape(keyword)}(?!\w)", query) is not None


def load_knowledge(directory: str, keywords: list[str]) -> list[dict]:
    """Files whose keyword line matches one of the article's keywords, capped at MAX_CHARS in total."""
    if not os.path.isdir(directory):
        return []
    queries = [fold(k) for k in keywords if k.strip()]
    picked, total = [], 0
    for name in sorted(os.listdir(directory)):
        if not name.endswith(".md"):
            continue
        loaded = read_file(os.path.join(directory, name))
        if loaded is None:
            continue
        file_keywords, body = loaded
        if not any(matches(kw, q) for kw in file_keywords for q in queries):
            continue
        room = MAX_CHARS - total
        if room <= 0:
            break
        text = body[:room]
        picked.append({"name": name[:-3], "text": text})
        total += len(text)
    return picked

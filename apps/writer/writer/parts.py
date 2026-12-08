"""One part of an article (the intro or a section) and how its stream is shown."""

import re
from dataclasses import dataclass

from writer.citations import parse_markers

INTRO = -1
_MARKER = re.compile(r"[ \t]*⟦[^⟦⟧]*⟧")
_HEADING = re.compile(r"^[ \t]*#{1,6}[ \t]+([^\n]*)(?:\n+|\Z)", re.MULTILINE)


class DisplayFilter:
    """Streams text to the browser without ever showing a source marker, even a split one."""

    def __init__(self):
        self.buffer = ""

    def feed(self, chunk: str) -> str:
        self.buffer += chunk
        cut = len(self.buffer)
        opened = self.buffer.rfind("⟦")
        if opened != -1 and "⟧" not in self.buffer[opened:] and cut - opened < 60:
            cut = opened
        # Trailing spaces wait: the next thing may be a marker, which takes them with it.
        cut = len(self.buffer[:cut].rstrip(" \t"))
        head, self.buffer = self.buffer[:cut], self.buffer[cut:]
        return self._clean(head)

    def flush(self) -> str:
        head, self.buffer = self.buffer, ""
        return self._clean(re.sub(r"[ \t]*⟦[^⟧]*$", "", head)).rstrip()

    @staticmethod
    def _clean(text: str) -> str:
        return _MARKER.sub("", text).replace("⟦", "").replace("⟧", "")


@dataclass
class Part:
    index: int
    text: str
    claims: list[dict]
    complete: bool = True


def _without_headings(raw: str, others: set[str]) -> str:
    """Headings come from the outline, so none written by the model stays.

    Text under another section's heading is written in that section's own turn and is cut.
    """
    raw = re.sub(r"\A\s*#{1,6}[^\n]*(\n+|\Z)", "", raw)
    for found in _HEADING.finditer(raw):
        if found.group(1).strip().casefold() in others:
            raw = raw[: found.start()]
            break
    return _HEADING.sub("", raw)


def make_part(index: int, raw: str, allowed: set[str], complete: bool, others: set[str] = frozenset()) -> Part:
    raw = _without_headings(raw, others)
    text, claims = parse_markers(raw, allowed)
    return Part(index, text, claims, complete and bool(text))


def heading_of(doc: dict, index: int) -> str:
    return "Mở bài" if index == INTRO else doc["outline"]["sections"][index]["heading"]


def allowed_ids(doc: dict, index: int) -> list[str]:
    sections = doc["outline"]["sections"]
    chosen = sections if index == INTRO else [sections[index]]
    return list(dict.fromkeys(i for s in chosen for i in s.get("sourceIds", [])))


def assemble(doc: dict, parts: list[Part], faq: list[dict], head: dict | None = None) -> dict:
    """A DraftDoc; parts not written yet are empty and listed as incomplete.

    `head` is the current article: its title, meta and slug may have been changed by the user.
    """
    outline = doc["outline"]
    by_index = {p.index: p for p in parts}
    indexes = [INTRO, *range(len(outline["sections"]))]
    text = {i: by_index[i].text if i in by_index else "" for i in indexes}
    head = head or {"title": outline["titles"][doc["chosenTitle"]], "meta": outline["meta"], "slug": outline["slug"]}
    return {
        "draft": {
            "title": head["title"],
            "meta": head["meta"],
            "slug": head["slug"],
            "focusKeyword": outline["focusKeyword"],
            "secondary": {s["heading"]: s["secondary"] for s in outline["sections"]},
            "intro": text[INTRO],
            "sections": [
                {"heading": s["heading"], "level": s["level"], "text": text[i], "sourceIds": s.get("sourceIds", [])}
                for i, s in enumerate(outline["sections"])
            ],
            "claims": [c for i in indexes if i in by_index for c in by_index[i].claims],
        },
        "faq": faq,
        "incomplete": [i for i in indexes if i not in by_index or not by_index[i].complete],
    }


def parts_of(draft_doc: dict) -> list[Part]:
    draft = draft_doc["draft"]
    texts = {INTRO: draft["intro"], **{i: s["text"] for i, s in enumerate(draft["sections"])}}
    return [
        Part(i, t, [c for c in draft["claims"] if c["sentence"] in t], i not in draft_doc["incomplete"])
        for i, t in texts.items()
    ]

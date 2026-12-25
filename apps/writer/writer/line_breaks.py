"""Text of an article whose line breaks came as the two characters "\\n"."""

import re

_SEVERAL = re.compile(r"(?:(?:\\r)?\\n){2,}")
_ONE = re.compile(r"(?:\\r)?\\n(.|$)", re.DOTALL)


def real_breaks(text: str) -> str:
    """Some models escape an answer twice, so a table or a list ends up on one line with "\\n" written in it.
    One of them before a small letter is left alone: that is a path such as C:\\new, not the start of a line."""
    if "\\n" not in text:
        return text
    text = _SEVERAL.sub("\n\n", text)
    return _ONE.sub(lambda m: m[0] if m[1].islower() else f"\n{m[1]}", text)


def with_real_breaks(content: dict) -> dict:
    """The same draft with its intro, sections and answers put right; anything else is untouched."""
    def fixed(row: dict, key: str) -> dict:
        return {**row, key: real_breaks(row[key])} if isinstance(row.get(key), str) else row

    draft = content.get("draft")
    if not isinstance(draft, dict):
        return content
    draft = fixed(draft, "intro")
    if draft.get("sections"):
        draft = {**draft, "sections": [fixed(s, "text") for s in draft["sections"]]}
    out = {**content, "draft": draft}
    return {**out, "faq": [fixed(f, "answer") for f in out["faq"]]} if out.get("faq") else out

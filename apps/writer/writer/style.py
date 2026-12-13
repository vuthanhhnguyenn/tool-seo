"""Tone and outline shape the user chose for one article, and the code checks on that shape."""

import re
from functools import lru_cache

from writer.models import WritingStyle
from writer.prompts import PROMPT_DIR

DEFAULT = WritingStyle().model_dump(by_alias=True)
WORDS_TOLERANCE = 0.25


@lru_cache(maxsize=1)
def tones() -> dict[str, str]:
    text = (PROMPT_DIR / "tones.md").read_text(encoding="utf-8")
    return {name: body.strip() for name, body in re.findall(r"^## (\w+)\n(.*?)(?=^## |\Z)", text, re.M | re.S)}


def style_of(stored: dict | None) -> dict:
    return DEFAULT | (stored or {})


def style_lines(style: dict) -> str:
    h2 = style["h2Count"]
    lines = [
        f"Giọng văn: {tones()[style['tone']]}",
        f"Độ dài cả bài: khoảng {style['targetWords']} từ (tổng targetWords các mục)",
        f"Số H2: {f'đúng {h2}' if h2 else 'tự quyết'}",
        f"H3: {'được dùng' if style['allowH3'] else 'không dùng H3'}",
    ]
    if style["toneNote"]:
        lines.append(f"Người dùng tả thêm về giọng (luật viết vẫn đứng trên): {style['toneNote']}")
    return "\n".join(lines)


def shape_findings(outline: dict, style: dict) -> list[dict]:
    sections = outline["sections"]
    found = []

    def add(rule_id: str, message: str, level: str = "B") -> None:
        found.append({"ruleId": rule_id, "level": level, "message": message})

    h2 = sum(s["level"] == 2 for s in sections)
    if style["h2Count"] and h2 != style["h2Count"]:
        add("ST-01", f"Dàn ý có {h2} H2, người dùng chọn đúng {style['h2Count']}")
    if not style["allowH3"] and any(s["level"] == 3 for s in sections):
        add("ST-02", "Người dùng tắt H3 nhưng dàn ý còn H3")
    total, wanted = sum(s["targetWords"] for s in sections), style["targetWords"]
    if abs(total - wanted) > wanted * WORDS_TOLERANCE:
        add("ST-03", f"Các mục dự kiến có {total} từ. Bạn đã chọn khoảng {wanted} từ.", "W")
    return found

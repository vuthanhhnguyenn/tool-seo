"""Tone and outline shape the user chose for one article, and the code checks on that shape."""

import re
from functools import lru_cache

from writer.models import WritingStyle
from writer.prompts import PROMPT_DIR

DEFAULT = WritingStyle().model_dump(by_alias=True)
WORDS_TOLERANCE = 0.25
CUT_OFF = 0.4
# Below this length an article needs no sub-sections.
SHORT_ARTICLE = 700
# Bài ngắn hơn thì gộp các nhóm vào một bảng.
MANY_H3_WORDS = 1800
FORMAT_NAMES = {"bang": "bảng", "cac_buoc": "các bước"}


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


def shape_findings(outline: dict, style: dict, frame: dict | None = None) -> list[dict]:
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
    # The model sometimes stops after the first section.
    if total < wanted * CUT_OFF:
        add("ST-04", f"Dàn ý dừng giữa chừng: mới có {len(sections)} mục, {total} từ cho bài {wanted} từ. "
            "Lập đủ các mục theo ý định tìm kiếm.")
    split = any(a["level"] == 2 and b["level"] == 3 and c["level"] == 3
                for a, b, c in zip(sections, sections[1:], sections[2:]))
    if wanted >= SHORT_ARTICLE and style["allowH3"] and h2 >= 4 and not split:
        add("ST-05", "Chưa có H2 nào được chia thành các H3. Chọn 1 đến 3 H2 nói về nhiều loại, khổ, kích thước, chất liệu "
            "hoặc trường hợp dùng, tách mỗi nhóm thành một mục H3 (level 3) đứng ngay sau H2 đó, mỗi H2 có 2 đến 4 H3. "
            "Giữ nguyên các H2 còn lại.", "W")
    frame = frame or {}
    h3 = len(sections) - h2
    if style["allowH3"] and wanted >= MANY_H3_WORDS and h3 < frame.get("minH3", 0):
        add("ST-06", f"Bài kiểu {frame['name']} mới có {h3} H3. Làm theo <khung_bai>: tách mỗi nhóm trong bảng phân loại "
            "thành một H3 và 4–6 mã hay loại thường gặp thành từng H3, đủ các phần còn lại của khung.", "W")
    if (needed := frame.get("format")) and not any(s.get("format") == needed for s in sections):
        add("ST-07", f"Bài kiểu {frame['name']} cần ít nhất một mục viết dạng {FORMAT_NAMES[needed]} (format \"{needed}\").", "W")
    return found

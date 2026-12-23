"""Bài AI viết thật có lỗi thật (apps/api/src/core/rules/golden): bước dọn văn phải sạch chúng mà không mất nội dung."""

import json
from pathlib import Path

import pytest

from writer.parts import clean_text
from writer.links import strong_internal

GOLDEN = Path(__file__).parents[2] / "api/src/core/rules/golden"


@pytest.mark.parametrize("name", [n for n in json.loads((GOLDEN / "expected.json").read_text(encoding="utf-8"))])
def test_cleaning_removes_leaked_labels_and_keeps_every_other_word(name):
    draft = json.loads((GOLDEN / f"{name}.json").read_text(encoding="utf-8"))["draft"]
    for text in [draft["intro"], *(s["text"] for s in draft["sections"])]:
        cleaned = clean_text(text)
        assert "Mục cha" not in cleaned and "ngày đồng bộ" not in cleaned
        gone = len(text.split()) - len(cleaned.split())
        assert gone <= 2 * text.count("Mục cha:") + 5 * text.count("ngày đồng bộ")


@pytest.mark.parametrize(("raw", "clean"), [
    ("Mục cha: khổ cuộn quan trọng.", "Khổ cuộn quan trọng."),
    ("**Mục cha:** Khổ cuộn.", "Khổ cuộn."),
    ("- Phải nói: giá rõ.", "- Giá rõ."),
    ("Danh mục cha: hộp.", "Danh mục cha: hộp."),
    ("Mức 9.000đ là giá tham khảo tại ngày đồng bộ **19/12/2026**.", "Mức 9.000đ là giá tham khảo."),
    ("Hàng giao ngày 19/12/2026.", "Hàng giao ngày 19/12/2026."),
])
def test_clean_text_cases(raw, clean):
    assert clean_text(raw) == clean


def test_only_anchors_that_name_the_target_are_inserted_without_asking():
    def link(anchor, url="https://x.vn/a", kind="internal", title=None):
        return {"anchor": anchor, "url": url, "kind": kind, "title": title or anchor}

    good = link("quy cách đóng gói hàng dễ vỡ")
    weak = [link("hộp carton 3 lớp", title="Hộp carton 5 lớp"), link("địa chỉ"), link("công dụng"), link("tái sử dụng"), link("băng keo"), link("thùng carton đóng hàng"),
            link("tiêu chuẩn bao bì quốc gia", kind="external"), link("băng dính hàng dễ vỡ", "https://x.vn/chinh-no/")]
    assert strong_internal([good, *weak], "thùng carton đóng hàng", "https://x.vn/chinh-no") == [good]

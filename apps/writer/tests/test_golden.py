"""Bài AI viết thật có lỗi thật (apps/api/src/core/rules/golden): bước dọn văn phải sạch chúng mà không mất nội dung."""

import json
from pathlib import Path

import pytest

from writer.parts import clean_text
from writer.links import LinkPick, Target, check_picks, deterministic_picks, strong_internal
from writer.site_products import render_product_doc, render_products_section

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


def test_an_anchor_cut_mid_phrase_is_not_picked():
    parts = {0: "Đọc cách sử dụng xốp nổ đúng cách trước khi gói."}
    target = Target(id="post:1", title="Hướng dẫn sử dụng bọc xốp nổ đúng cách", url="https://x.vn/a", kind="post")
    assert all(pick.anchor != "xốp nổ đúng" for pick in deterministic_picks(parts, {0: [target]}))
    assert check_picks([LinkPick(section_index=0, anchor="xốp nổ đúng", target_id="post:1", reason="")], parts, [target]) == []


def test_website_specs_come_before_the_description_and_never_carry_a_price():
    text = render_product_doc({"name": "Băng dính", "url": "u", "description":
                               "Giới thiệu dài.\nChiều rộng | 4.8cm, 5cm\nGiá bán lẻ | 9.000đ"})["text"]
    assert text.index("Chiều rộng | 4.8cm") < text.index("Giới thiệu dài.") and text.count("4.8cm") == 1
    assert "Giá bán lẻ" not in text.split("Mô tả:")[0]


def test_the_page_price_table_reaches_the_facts_with_its_header():
    page = "Tiêu đề | Thông số\nMàng | 45 mic\nLời dẫn\nLoại lõi | Trọng lượng | Giá lẻ\nLõi giấy | 0.2kg | 9.000 đ/cuộn\nHết"
    product = {"name": "Băng dính", "url": "u", "price": "9000", "description": page}
    facts = render_products_section([product])
    assert "Loại lõi | Trọng lượng | Giá lẻ\n  Lõi giấy | 0.2kg | 9.000 đ/cuộn" in facts and "45 mic" not in facts
    specs = render_product_doc(product)["text"].split("Mô tả:")[0]
    assert "45 mic" in specs and "9.000" not in specs


def test_only_anchors_that_name_the_target_are_inserted_without_asking():
    def link(anchor, url="https://x.vn/a", kind="internal", title=None):
        return {"anchor": anchor, "url": url, "kind": kind, "title": title or anchor}

    good = link("quy cách đóng gói hàng dễ vỡ")
    weak = [link("hướng dẫn xốp nổ bọc hàng", title="Khác hẳn"), link("hộp carton 3 lớp", title="Hộp carton 5 lớp"), link("địa chỉ"), link("công dụng"), link("tái sử dụng"), link("băng keo"), link("thùng carton đóng hàng"),
            link("tiêu chuẩn bao bì quốc gia", kind="external"), link("băng dính hàng dễ vỡ", "https://x.vn/chinh-no/")]
    assert strong_internal([good, *weak], "thùng carton đóng hàng", "https://x.vn/chinh-no") == [good]

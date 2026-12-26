"""Bài tra cứu (mã, ký hiệu, tiêu chuẩn) có khung riêng; câu nói lại y ý trong một đoạn thì bỏ."""

import pytest

from writer.parts import drop_said_twice
from writer.style import is_lookup, shape_findings, style_of


@pytest.mark.parametrize("keyword,lookup", [
    ("mã FEFCO", True), ("tiêu chuẩn FEFCO", True), ("các loại sóng carton", True), ("ký hiệu trên thùng carton", True),
    ("thùng carton 5 lớp", False), ("in mã vạch lên thùng", False), ("bảnghiệu", False),
])
def test_lookup_keywords(keyword, lookup):
    assert is_lookup(keyword) is lookup


def test_the_fuller_of_two_sentences_that_say_the_same_stays():
    short = "0201 không cần khuôn bế, còn 0427 cần khuôn riêng cho từng kích thước."
    full = "0201 không cần khuôn bế nên đổi kích thước không phát sinh phí khuôn, còn 0427 cần khuôn riêng cho từng kích thước."
    assert drop_said_twice(f"Mở đầu. {short} {full}\n\nĐoạn sau.") == f"Mở đầu. {full}\n\nĐoạn sau."


def test_sentences_that_differ_by_one_word_both_stay():
    text = "Thùng 0201 có hai cánh ngoài gặp nhau ở giữa miệng. Thùng 0204 có hai cánh trong gặp nhau ở giữa miệng."
    assert drop_said_twice(text) == text
    table = "| 0201 | hai cánh ngoài gặp nhau ở giữa miệng thùng. hai cánh ngoài gặp nhau ở giữa miệng thùng. |"
    assert drop_said_twice(table) == table


def test_a_long_lookup_article_needs_a_section_for_each_group():
    def rules(h3: int, lookup: bool, words: int = 3000) -> list[str]:
        sections = [{"level": 2, "targetWords": words // (h3 + 3)}] * 3 + [{"level": 3, "targetWords": words // (h3 + 3)}] * h3
        return [f["ruleId"] for f in shape_findings({"sections": sections}, style_of({"targetWords": words}), lookup)]

    assert rules(3, True) == ["ST-06"]
    assert rules(12, True) == rules(3, False) == rules(3, True, 1200) == []

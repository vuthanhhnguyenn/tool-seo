from fakes import HEADERS

from writer.export_service import to_html
from writer.voice_cleanup import clean_voice, strip_invisible


def test_replaces_bureaucratic_phrases():
    text, changes = clean_voice("Bạn tiến hành đo hộp một cách hiệu quả.")
    assert text == "Bạn đo hộp."
    assert len(changes) == 2


def test_keeps_tables_and_placeholders():
    raw = "| tiến hành đo | x |\n[CẦN BỔ SUNG: tiến hành việc đo]"
    assert clean_voice(raw) == (raw, [])


def test_strips_invisible_but_keeps_emoji_join():
    assert strip_invisible("hộp\u200b carton\u00a0x") == "hộp carton x"
    assert strip_invisible("👨\u200d👩") == "👨\u200d👩"


def test_capital_kept():
    assert clean_voice("Tiến hành đo thùng.")[0] == "Đo thùng."


def test_export_strips_invisible_and_keeps_the_link():
    draft = {"intro": "Mở.", "sections": [{"heading": "A", "level": 2, "text": "Chọn\u200b hộp carton nắp gài nhé."}]}
    link = {"sectionIndex": 0, "anchor": "hộp carton nắp gài", "url": "https://hupuna.com/a/", "kind": "internal"}
    body, _ = to_html(draft, [], [link])
    assert "\u200b" not in body
    assert '<a href="https://hupuna.com/a/">hộp carton nắp gài</a>' in body


def test_comparisons_with_hieu_qua_are_left_alone():
    for raw in ("Quấn một cách hiệu quả hơn so với tay.", "Dùng một cách hiệu quả nhất."):
        assert clean_voice(raw) == (raw, [])


def test_an_assigned_keyword_is_never_rewritten():
    raw = "Xem cách quấn màng PE một cách hiệu quả."
    assert clean_voice(raw, keep=["quấn màng PE một cách hiệu quả"]) == (raw, [])


def test_only_the_removal_point_is_capitalised():
    assert clean_voice("Tiến hành việc đo xong. vd. iPhone tốt.")[0] == "Đo xong. vd. iPhone tốt."
    assert clean_voice("Ghi lại. Tiến hành việc đo hộp.")[0] == "Ghi lại. Đo hộp."


def test_indentation_and_hard_breaks_survive():
    assert clean_voice("    - tiến hành đo hộp  ")[0] == "    - đo hộp  "


def test_strips_article_49_prose_indent_and_keeps_lists_and_table_columns():
    lead = "Nếu cần so sánh rõ hơn, bạn có thể đọc hướng dẫn phân biệt carton 3 lớp và 5 lớp."
    markup = "\n    - đo hộp\n    * đo tiếp\n    1. ghi số\n   | A | B |"
    assert clean_voice(" " + lead + markup) == (lead + markup, ["khoảng trắng đầu dòng"])
    assert clean_voice(lead) == (lead, [])

def test_common_misspellings_are_fixed():
    assert clean_voice("Địa chỉ bán màng PE uy tin, giá tốt")[0] == "Địa chỉ bán màng PE uy tín, giá tốt"
    assert clean_voice("Hàng chuẩn chát lượng")[0] == "Hàng chuẩn chất lượng"

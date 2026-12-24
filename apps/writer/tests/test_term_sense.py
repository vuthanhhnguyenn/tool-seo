from unittest.mock import patch

from writer.complete import add_reading_line
from writer.draft_service import DraftService
from writer.parts import Part
from writer.site_products import is_named_by, names_place
from writer.term_sense import sense_doc

PAGES = [
    {"kind": "post", "title": "Những điều bạn cần biết về bìa carton lạnh", "url": "https://h/a", "summary": "Bìa cứng, mặt trắng mịn"},
    {"kind": "post", "title": "Khay carton đựng nông sản", "url": "https://h/b", "summary": "Khay sóng"},
    {"kind": "product", "title": "Hộp carton lạnh", "url": "https://h/c", "summary": "x"},
]


class Be:
    def term_pages(self, terms):
        return PAGES


def test_sense_comes_from_posts_that_name_the_material():
    doc = sense_doc(Be(), "khay carton lạnh")
    assert "Bìa cứng, mặt trắng mịn" in doc["text"]
    assert "Khay sóng" not in doc["text"]
    assert sense_doc(Be(), "màng PE") is None


def test_near_namesake_and_place_pages_are_not_link_targets():
    assert not is_named_by({"name": "Khay carton đựng gà quay size 25x25x5cm"}, ["khay carton lạnh"])
    assert names_place("Chọn mua băng dính Hà Nội tại địa chỉ uy tín")
    assert not names_place("Cách tẩy keo băng dính trên mọi bề mặt")


def test_reading_line_ends_the_last_paragraph_and_keeps_tables():
    text = "Lau sạch bề mặt. Dán thử.\n\n| a | b |\n|---|---|"
    got = add_reading_line(text, "Cách tẩy keo băng dính trên mọi bề mặt, không làm hỏng đồ vật")
    assert got.split("\n\n")[0].endswith("Cách tẩy keo băng dính trên mọi bề mặt.")
    assert got.endswith("|---|---|")
    assert add_reading_line("- một\n- hai", "Cách tẩy keo băng dính") is None


def test_pages_the_writer_left_out_get_a_reading_line():
    service = DraftService.__new__(DraftService)
    service.check = lambda article, doc, content: {"findings": []}
    titles = ["Cách tẩy keo băng dính trên mọi bề mặt", "Phân biệt băng dính vải và băng dính giấy"]
    doc = {"outline": {"focusKeyword": "băng dính vải", "h1": "", "titles": [""], "chosenTitle": 0, "meta": "", "slug": "", "sections": [
        {"heading": t, "level": 2, "linkTargets": [{"targetId": f"post:{i}", "title": t, "url": f"https://h/{i}", "kind": "post"}]}
        for i, t in enumerate(titles)]}}
    parts = [Part(-1, "Mở bài.", True), Part(0, "Lau sạch rồi dán.", True), Part(1, "So hai loại.", True)]
    with patch("writer.draft_service.assemble", return_value={}):
        named, _, added = service._name_pages({}, doc, parts, [], {"findings": []})
    assert added == 2
    assert all(title in part.text for title, part in zip(titles, named[1:]))

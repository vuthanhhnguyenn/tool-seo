from unittest.mock import patch

from fakes import HEADERS
from writer.complete import add_reading_line, fill_internal_links
from writer.draft_service import DraftService
from writer.parts import Part
from writer.site_products import is_named_by, names_other_use, names_place, names_same_use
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


def test_a_page_for_another_use_is_not_a_link_target():
    shoes = "hộp carton đựng giày"
    assert names_other_use("Hộp carton đựng nồi cơm điện", shoes)
    assert names_other_use("Hộp đựng bánh bao bằng giấy", shoes)
    assert names_other_use("In hộp giấy đựng mỹ phẩm đẹp", "hộp giấy đựng thực phẩm")
    assert names_other_use("Thùng carton đựng sầu riêng", "thùng carton chuyển nhà")
    assert not names_other_use("Hộp carton sóng là gì? Đặc điểm, công dụng", shoes)
    assert not names_other_use("In hộp giấy đựng thực phẩm chức năng giá rẻ", "hộp giấy đựng thực phẩm")
    assert not names_other_use("Thùng carton đựng sầu riêng", "thùng carton")
    assert names_same_use("Mua hộp carton đựng giày Hà Nội uy tín, giá rẻ", shoes)


def test_reading_line_follows_the_last_paragraph_and_keeps_tables():
    text = "Lau sạch bề mặt. Dán thử.\n\n| a | b |\n|---|---|"
    got = add_reading_line(text, "Cách tẩy keo băng dính trên mọi bề mặt, không làm hỏng đồ vật")
    assert got.split("\n\n")[0] == "Lau sạch bề mặt. Dán thử." and got.split("\n\n")[1].endswith("Cách tẩy keo băng dính trên mọi bề mặt.")
    assert got.endswith("|---|---|")
    assert add_reading_line("- một\n- hai", "Cách tẩy keo băng dính") is None


def test_an_article_without_any_internal_link_gets_one_reading_line():
    service = DraftService.__new__(DraftService)
    service.check = lambda article, doc, content: {"findings": []}
    titles = ["Cách tẩy keo băng dính trên mọi bề mặt", "Phân biệt băng dính vải và băng dính giấy"]
    doc = {"outline": {"focusKeyword": "băng dính vải", "h1": "", "titles": [""], "chosenTitle": 0, "meta": "", "slug": "", "sections": [
        {"heading": t, "level": 2, "linkTargets": [{"targetId": f"post:{i}", "title": t, "url": f"https://h/{i}", "kind": "post"}]}
        for i, t in enumerate(titles)]}}
    parts = [Part(-1, "Mở bài.", True), Part(0, "Lau sạch rồi dán.", True), Part(1, "So hai loại.", True)]
    with patch("writer.draft_service.assemble", return_value={}):
        named, _, added = service._name_pages({}, doc, parts, [], {"findings": []})
    assert added == 1
    assert titles[0] in named[1].text and named[2].text == "So hai loại."


def test_a_saved_article_gets_the_internal_links_it_lacks():
    content = {"links": [], "draft": {"sections": [
        {"heading": "Cách bóc băng dính", "text": "Lau sạch bề mặt rồi bóc băng dính thật chậm."},
        {"heading": "Phân biệt các loại băng dính vải", "text": "Băng dính vải dai hơn băng dính giấy."}]}}
    targets = [{"targetId": f"post:{i}", "title": title, "url": f"https://h/{i}", "kind": "post"} for i, title in enumerate(
        ["Cách tẩy keo băng dính trên mọi bề mặt", "Phân biệt băng dính vải và băng dính giấy", "Túi giấy kraft có quai"])]
    got = fill_internal_links(content, targets, "băng dính vải")
    assert sorted(link["url"] for link in got["links"]) == ["https://h/0", "https://h/1"]
    for link in got["links"]:
        assert link["anchor"] in got["draft"]["sections"][link["sectionIndex"]]["text"]


def test_the_topic_route_names_the_thing_and_its_products(client, be):
    be.products_data = [{"id": 1, "name": "Khay carton đựng gà quay", "url": "https://h/ga"},
                        {"id": 2, "name": "Khay carton lạnh in logo", "url": "https://h/lanh"}]
    got = client.post("/writing/knowledge/topic", json={"keyword": "khay carton lạnh"}, headers=HEADERS)
    body = got.json()
    assert body["sense"] == "" and body["productUrls"] == ["https://h/lanh"] and body["listed"] is True

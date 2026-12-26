"""Trang được chọn để link, và nội dung thật của trang đó đưa cho AI."""

import httpx
import pytest
from fakes import FakeBe

from writer import outside
from writer.draft_service import section_packet
from writer.outline_service import OutlineService
from writer.parts import unwrap_page_names
from writer.site_pages import SitePages, notes_of
from writer.site_products import is_near_product, names_other_season, names_other_use, things_named

REAL_GET = outside._get  # before conftest puts its stand-in there
BAG = {"title": "Túi bóng khí 2 lớp chống sốc", "url": "https://hupuna.com/tui-bong-khi", "kind": "product"}


@pytest.mark.parametrize("title,focus,near", [
    ("Túi bóng khí 2 lớp chống sốc", "túi khí chèn hàng", True),
    ("Túi giấy đựng trà", "túi khí chèn hàng", False),
    ("Hộp carton đối khẩu in 3 màu", "hộp carton lạnh", True),
    ("Hộp carton 20x15x10cm nắp đối", "hộp carton lạnh", False),
    ("Hộp carton đựng nồi cơm điện", "hộp carton đựng giày", False),
])
def test_a_near_product_is_the_same_kind_of_thing(title, focus, near):
    assert is_near_product(title, focus) is near


def test_a_page_about_holding_something_else_is_left_out():
    assert names_other_use("In túi giấy đựng giày", "túi khí chèn hàng")
    assert not names_other_use("Hộp carton đựng giày", "hộp carton")


def test_seasonal_goods_wait_for_their_season():
    assert names_other_season("Hộp bánh trung thu giấy cứng", "hộp giấy đựng thực phẩm")
    assert not names_other_season("Hộp quà Tết", "hộp quà tết 2027")


def test_products_come_first_but_leave_room_for_posts():
    be = FakeBe()
    be.targets = [{"id": f"post:{i}", "title": f"Túi khí chèn hàng phần {i}", "url": f"https://hupuna.com/{i}", "kind": "post"} for i in range(5)]
    be.targets += [{"id": f"product:{i}", "title": f"Túi bóng khí loại {i}", "url": f"https://hupuna.com/p{i}", "kind": "product"} for i in range(5)]
    kinds = [t["kind"] for t in OutlineService(None, be, None).idea_links("túi khí chèn hàng", [])]
    assert kinds == ["product", "product", "post", "post", "post"]


def test_many_secondary_keywords_do_not_hide_the_page_of_the_main_one():
    be = FakeBe()
    other = {"id": "post:9", "title": "Cách chọn thùng giấy", "url": "https://hupuna.com/thung", "kind": "post"}
    be.link_targets = lambda terms: [{**BAG, "id": "product:1"}] if len(terms) == 1 else [other]
    found = OutlineService(None, be, None).idea_links("túi khí chèn hàng", ["túi khí giấy kraft", "cách chọn túi khí"])
    assert [t["targetId"] for t in found] == ["product:1"]


def test_an_outline_with_enough_posts_still_gets_one_product():
    post = [{"targetId": f"post:{i}", "title": "Túi khí", "url": f"https://hupuna.com/{i}", "kind": "post"} for i in range(3)]
    sections = [{"heading": f"Chọn túi bóng khí {i}", "linkTargets": [post[i]]} for i in range(3)]
    product = [{**BAG, "targetId": "product:1"}, {**BAG, "targetId": "product:2", "url": "https://hupuna.com/khac"}]
    OutlineService(None, FakeBe(), None)._top_up_links(product, sections, {})
    assert [t["targetId"] for s in sections for t in s["linkTargets"] if t["kind"] == "product"] == ["product:1"]


def test_notes_keep_the_opening_and_the_figures_but_no_price():
    opening = "Túi bóng khí là bao bì chống sốc làm từ màng PE, dùng để bọc hàng dễ vỡ khi vận chuyển."
    notes = notes_of(f"{opening}\n[caption id=1]Ảnh 2 lớp[/caption]\nCấu tạo | 2 lớp\nGiá | 1.200đ\nQuy cách:")
    assert notes == f"{opening}\nCấu tạo | 2 lớp"


def test_a_post_is_read_from_the_website_and_kept(monkeypatch):
    calls = []

    def get(url, params=None):
        calls.append((url, params))
        body = "<div>5/5</div><h2>Cấu tạo</h2><p>Hộp nắp gài 2 đầu là hộp giấy có hai nắp đóng mở ở hai đầu, dễ gấp.</p>"
        return httpx.Response(200, json=[{"content": {"rendered": body}}])

    monkeypatch.setattr("writer.outside._get", get)
    pages = SitePages(FakeBe(), "https://hupuna.com")
    target = {"title": "Hộp nắp gài 2 đầu", "url": "https://hupuna.com/hop-nap-gai-2-dau", "kind": "post"}
    assert "hai nắp đóng mở" in pages.notes(target) and "Trang có các phần: Cấu tạo" in pages.notes(target)
    assert calls == [("https://hupuna.com/wp-json/wp/v2/posts", {"slug": "hop-nap-gai-2-dau", "_fields": "content"})]
    assert pages.notes({**target, "url": "https://khac.com/x", "summary": "Tóm tắt"}) == "Tóm tắt" and len(calls) == 1


def test_the_section_is_told_what_the_linked_product_page_says():
    doc = {"brief": {}, "outline": {"focusKeyword": "túi khí", "sections": [
        {"heading": "Chọn túi", "targetWords": 100, "mustCover": [], "linkTargets": [{**BAG, "targetId": "product:1"}]}]}}
    packet = section_packet(doc, 0, pages={BAG["url"]: "Cấu tạo | 2 lớp"})
    assert "Sản phẩm của Hupuna hợp với mục này" in packet and "Cấu tạo | 2 lớp" in packet


def test_a_page_name_is_not_a_missing_fact():
    title = "Túi chống sốc gói hàng nhiều kích thước, tiện lợi khi đóng hàng"
    text = "Xem các dòng [CẦN BỔ SUNG: Túi chống sốc gói hàng nhiều kích thước] cho phụ kiện, giá [CẦN BỔ SUNG: giá túi]."
    assert unwrap_page_names(text, [title]) == "Xem các dòng túi chống sốc gói hàng nhiều kích thước cho phụ kiện, giá [CẦN BỔ SUNG: giá túi]."


def test_headings_give_the_things_they_name():
    assert things_named(["Mã FEFCO là gì?", "Hộp nắp gài 0427 và hộp âm dương nhóm 03", "Các mã FEFCO thùng, hộp carton hay gặp"]) == [
        "hộp nắp gài", "hộp âm dương", "hộp carton"]


def test_a_keyword_without_a_page_links_to_the_things_its_headings_name():
    be = FakeBe()
    pages = {"hộp nắp gài": [{"id": "product:1", "title": "Hộp nắp gài 3 lớp", "url": "https://hupuna.com/nap-gai", "kind": "product"}],
             "hộp âm dương": [{"id": "post:2", "title": "File lịch âm dương 2027", "url": "https://hupuna.com/lich", "kind": "post"}]}
    be.link_targets = lambda terms: pages.get(terms[0], [])
    sections = [{"heading": h, "angle": "", "secondary": [], "targetWords": 200} for h in ("Mã FEFCO là gì?", "Hộp nắp gài 0427 và hộp âm dương nhóm 03")]
    article = {"focus_keyword": "mã FEFCO", "style": None, "idea_links": []}
    OutlineService(None, be, None)._plan_outline_links(article, {"outline": {"sections": sections}})
    assert [[t["title"] for t in s["linkTargets"]] for s in sections] == [[], ["Hộp nắp gài 3 lớp"]]


def test_a_post_is_really_asked_from_the_website(monkeypatch):
    asked = []

    def get(url, params=None, **_):
        asked.append((url, params))
        return httpx.Response(200, json=[{"content": {"rendered": "<p>Hộp giấy in offset dùng giấy Ivory hoặc Duplex, bồi thêm sóng E khi cần cứng hơn.</p>"}}])

    monkeypatch.setattr(outside, "_get", REAL_GET)
    monkeypatch.setattr(httpx, "get", get)
    notes = SitePages(FakeBe(), "https://hupuna.com").notes({"url": "https://hupuna.com/hop-giay-in-offset", "kind": "post"})
    assert "Ivory" in notes
    assert asked == [("https://hupuna.com/wp-json/wp/v2/posts", {"slug": "hop-giay-in-offset", "_fields": "content"})]

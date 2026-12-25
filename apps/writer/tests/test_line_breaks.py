"""Line breaks an AI wrote as the characters "\\n" never reach the saved article or the copy for WordPress."""

from writer.export_service import to_html
from writer.line_breaks import real_breaks, with_real_breaks

BROKEN = "Bảng khổ cuộn:\\n\\n| Khổ | Dùng cho |\\n| :--- | :--- |\\n| 20 cm | Mỹ phẩm |\\n\\n- Ý một\\n- Ý hai"


def test_a_table_and_a_list_come_back():
    draft = {"intro": "Mở\\n\\nbài", "sections": [{"heading": "Khổ", "level": 2, "text": BROKEN}]}
    fixed = with_real_breaks({"draft": draft, "faq": [{"question": "Q", "answer": "Một\\n\\nHai"}]})
    html, faq = to_html(fixed["draft"], fixed["faq"])
    assert "<h2>Khổ</h2>" in html and "<table>" in html and html.count("<li>") == 2
    assert "\\n" not in html + faq


def test_a_path_stays_as_it_is():
    assert real_breaks(r"Mở thư mục C:\new rồi chạy") == r"Mở thư mục C:\new rồi chạy"
    assert real_breaks("Một\nHai") == "Một\nHai"


def test_an_old_article_is_put_right_when_read_and_when_saved(store):
    article = store.create_article({"focus_keyword": "xốp nổ"}, "t")
    content = {"draft": {"title": "T", "intro": "Mở", "sections": [{"heading": "Khổ", "level": 2, "text": BROKEN}]}, "faq": []}
    version = store.add_version(article, "draft", content, None, "user", "", "t")
    assert "\\n" not in store.versions.find_one({"_id": version})["content"]["draft"]["sections"][0]["text"]
    store.versions.update_one({"_id": version}, {"$set": {"content": content}})
    assert "\\n" not in store.get_version(version)["content"]["draft"]["sections"][0]["text"]

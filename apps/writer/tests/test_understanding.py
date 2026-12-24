"""The AI asks about a product it is not sure of, once, and what the person confirms wins over every other source."""
from fakes import HEADERS

from writer.brief import reference
from writer.llm import LlmError

TOPIC = "/writing/knowledge/understanding"
CATALOG = [{"id": 1, "name": "Thùng carton đóng hàng", "url": "https://h/1", "description": "Dài 20 cm"},
           {"id": 2, "name": "Khay carton đựng gà quay", "url": "https://h/2"}]
ASKS = {"name": "carton lạnh", "isProduct": True, "meaning": "Có thể là bìa cứng.", "confident": False,
        "questions": [{"question": "Làm từ gì?", "why": "Hai nguồn khác nhau.", "options": ["Bìa cứng bồi giấy", "Giấy Ivory"]}]}
CLEAR = {"name": "thùng carton", "isProduct": True, "meaning": "Thùng giấy sóng.", "confident": True, "questions": []}
NOTE = {"name": "Carton lạnh", "meaning": "Bìa cứng ép dày, bồi giấy hai mặt.", "sells": "yes", "details": "Độ dày 1,5–5 mm, giá 9.000đ."}


def ask(client, keyword):
    got = client.post(TOPIC, json={"keyword": keyword}, headers=HEADERS)
    assert got.status_code == 200, got.text
    return got.json()


def save(client, **changes):
    return client.post("/writing/knowledge/products", json=NOTE | changes, headers=HEADERS)


def test_an_unknown_product_is_asked_about_until_someone_confirms_it(client, llm, be):
    be.products_data = CATALOG
    llm.answers = [ASKS, ASKS]
    first = ask(client, "khay carton lạnh")
    assert first["needsReview"] and first["questions"][0]["options"] and first["sells"] == "unknown"
    assert ask(client, "khay carton lạnh")["needsReview"]  # Closing the question does not count as an answer.
    assert "bai_tren_website" in llm.asked[-1][1] and "KHÔNG THẤY" in llm.asked[-1][1]
    assert save(client).json()["id"] == "carton-lanh"
    for keyword in ("khay carton lạnh", "hộp carton lạnh in logo", "Carton Lạnh"):
        assert not ask(client, keyword)["needsReview"], keyword
    assert len(llm.asked) == 2


def test_a_clear_product_is_never_asked_about_and_read_only_once(client, llm, be):
    be.products_data = CATALOG
    llm.answers = [CLEAR]
    assert not ask(client, "thùng carton")["needsReview"]
    assert not ask(client, "thùng  carton")["needsReview"]
    assert len(llm.asked) == 1


def test_a_listed_product_is_still_asked_about_when_sources_disagree(client, llm, be):
    be.products_data = CATALOG
    llm.answers = [CLEAR | {"questions": ASKS["questions"]}]
    got = ask(client, "thùng carton")
    assert got["needsReview"] and got["sells"] == "yes"


def test_a_how_to_is_not_a_product(client, llm, be):
    be.products_data = CATALOG
    llm.answers = [{"name": "", "isProduct": False, "meaning": "", "confident": False, "questions": []}]
    assert not ask(client, "cách bọc hàng dễ vỡ")["needsReview"]


def test_without_an_ai_only_unlisted_products_are_asked_about(client, llm, be):
    be.products_data = CATALOG
    llm.answers = [LlmError("hết tiền"), LlmError("hết tiền")]
    got = ask(client, "khay carton lạnh")
    assert got["needsReview"] and got["aiFailed"] and got["name"] == "khay carton lạnh"
    assert not ask(client, "thùng carton")["needsReview"]


def test_confirmed_facts_come_first_and_back_the_rule_check(client, store, be, settings):
    be.products_data = CATALOG
    save(client)
    article = {"focus_keyword": "khay carton lạnh", "secondary": [], "facts": "", "product_ids": None}
    docs, text, facts = reference(be, article, settings.knowledge_dir, store)
    assert docs[0]["name"] == "Người dùng đã xác nhận về sản phẩm" and "bồi giấy hai mặt" in docs[0]["text"]
    assert "1,5–5 mm" in text and "9.000đ" in facts
    # The material is confirmed, the tray made of it is not.
    assert "KHÔNG THẤY" in next(d["text"] for d in docs if d["name"].startswith("Hupuna có bán"))
    save(client, name="khay carton lạnh")
    docs, _, _ = reference(be, article, settings.knowledge_dir, store)
    assert "Người dùng đã xác nhận Hupuna có bán" in next(d["text"] for d in docs if d["name"].startswith("Hupuna có bán"))
    topic = client.post("/writing/knowledge/topic", json={"keyword": "khay carton lạnh"}, headers=HEADERS).json()
    assert "bồi giấy hai mặt" in topic["confirmed"]


def test_notes_are_listed_and_deleted(client):
    save(client)
    assert save(client, meaning=" ").status_code == 400
    items = client.get("/writing/knowledge/products", headers=HEADERS).json()["items"]
    assert [i["id"] for i in items] == ["carton-lanh"] and items[0]["updated_by"]
    assert client.delete("/writing/knowledge/products/carton-lanh", headers=HEADERS).status_code == 200
    assert client.delete("/writing/knowledge/products/carton-lanh", headers=HEADERS).status_code == 404

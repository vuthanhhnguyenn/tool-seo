"""The writer is told what Hupuna really sells, and the finished article is checked against it."""
from fakes import FakeBe
from test_draft import ready, run_refine

from writer.be_client import BeError
from writer.complete import CompleteEdit
from writer.factcheck import FAQ_START, apply_factcheck, unsupported
from writer.models import Outline
from writer.parts import Part
from writer.product_profile import product_profile

TAPE = [{"id": 1, "name": "Băng dính vàng đục", "url": "https://h/1"}, {"id": 2, "name": "Băng dính trắng trong", "url": "https://h/2"}]
FILM = [{"id": n, "name": f"Màng PE khổ {n}cm", "url": f"https://h/{n}", "price": str(n * 1000), "attributes": [],
         "description": "Mở đầu.\n" + "Lời giới thiệu dài. " * 20 + "\n" + "\n".join(f"Đoạn giới thiệu {i} " + "x" * 300 for i in range(20))
                        + "\nĐộ giãn 150–300%."} for n in range(5, 95, 10)]


def profile(products, keyword, secondary=()):
    be = FakeBe()
    be.products_data = products
    return product_profile(be, {"focus_keyword": keyword, "secondary": list(secondary)})


def test_a_product_hupuna_does_not_sell_is_said_plainly():
    got = profile(TAPE, "băng dính vải", ["băng dính trắng trong"])
    assert got["listed"] is False
    assert 'KHÔNG THẤY sản phẩm nào tên "băng dính vải"' in got["text"]
    assert "Băng dính vàng đục" in got["text"]


def test_every_size_and_the_last_measured_line_reach_the_writer():
    got = profile(FILM, "màng PE quấn hàng")
    assert got["listed"] is True
    assert all(f"Màng PE khổ {n}cm" in got["text"] for n in range(5, 95, 10))
    assert "Độ giãn 150–300%." in got["text"] and "giá từ 85.000đ" in got["text"]
    assert "Giá: 85.000đ" in got["prices"]  # The rule check blocks any price it cannot find here.


def test_an_unreadable_or_empty_catalog_never_means_not_sold():
    be = FakeBe()
    article = {"focus_keyword": "băng dính vải", "secondary": []}
    assert product_profile(be, article)["listed"] is None
    be.products_error = BeError("down")
    assert product_profile(be, article) == {"listed": None, "text": "", "prices": "", "confirmed": ""}


def test_numbers_are_matched_however_they_are_written():
    source = "Độ dày | 40 mic, 55 mic\nKhổ (cm) | 20 | 30\nGiá 12.000đ"
    assert unsupported("Dày 40–55 micron, khổ 20 cm, giá 12000 đồng", source) == []
    assert unsupported("Dày 60 mic, chịu 1,5 kg", source) == ["60 mic", "1,5 kg"]


def test_only_corrections_backed_by_the_data_are_applied():
    parts, faq = [Part(0, "Màng dày 60 mic. Kiện 500 kg quấn 5 vòng.", True)], [{"question": "Q?", "answer": "Vá được ống nước."}]
    def fix(quote, new, index=0):
        return CompleteEdit(section_index=index, quote=quote, replacement=new)
    got, answers, count = apply_factcheck(parts, faq, [
        fix("Màng dày 60 mic.", "Màng dày 17 mic."),
        fix("Kiện 500 kg quấn 5 vòng.", "Kiện 500 kg quấn 7 vòng."),
        fix("Kiện 500 kg quấn 5 vòng.", "Quấn tới khi đẩy thử kiện không xê dịch."),
        fix("Vá được ống nước.", "Không dùng để vá ống nước.", FAQ_START),
    ], "Độ dày 17 mic")
    assert (got[0].text, count) == ("Màng dày 17 mic. Quấn tới khi đẩy thử kiện không xê dịch.", 3)
    assert answers[0]["answer"] == "Không dùng để vá ống nước."


def test_the_finished_article_is_corrected_and_saved(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Loại này chịu 90 kg."], ["Mục hai."], ["Mở bài."]]
    llm.answers = [{"edits": []}, {"images": []}]
    llm.factchecks = [[{"sectionIndex": 0, "quote": "Loại này chịu 90 kg.", "replacement": "Bạn xếp thử vài thùng trước khi đặt nhiều."}]]
    got, versions = run_refine(llm, store, be, article)
    assert "90 kg" in llm.factchecked[0].split("<so_chua_co_nguon>")[1]
    assert got[-1][1]["detail"]["draft"]["draft"]["sections"][0]["text"].startswith("Bạn xếp thử")
    assert any(v["note"] == "AI đối chiếu sản phẩm: 1 chỗ" for v in versions)


def test_general_knowledge_is_corrected_from_the_pages_that_were_read(client, llm, store, be):
    article = ready(client, llm, store)
    store.update_article(article, competitor_run_id=7)
    be.competitor_reading = lambda run_id: {
        "thinVietnamese": False, "sources": [{"origin": "foreign", "authoritative": True, "facts": [{"text": "Thùng 0201 có 4 lớp nắp", "quote": "q"}]}],
        "synthesis": {"searchNeed": "", "mustHave": [], "opportunities": [], "questions": [], "terms": [], "conclusion": []}}
    llm.streams = [["Mã 0201 có 9 lớp nắp."], ["Mục hai."], ["Mở bài."]]
    llm.answers = [{"edits": []}, {"images": []}]
    llm.factchecks = [[{"sectionIndex": 0, "quote": "Mã 0201 có 9 lớp nắp.", "replacement": "Mã 0201 có 4 lớp nắp."}]]
    got, _ = run_refine(llm, store, be, article)
    assert got[-1][1]["detail"]["draft"]["draft"]["sections"][0]["text"].startswith("Mã 0201 có 4 lớp nắp")


def test_json_never_becomes_a_faq_question():
    leaked = '{\n \\"question\\": \\"Băng dính vải chống nước không?\\",\n \\"answer\\": \\"Có.\\"}'
    outline = {"titles": ["a", "b", "c"], "h1": "h", "meta": "m", "slug": "s",
               "sections": [{"heading": "Mục", "level": 2, "angle": "a", "secondary": [], "targetWords": 200}],
               "faq": [leaked, "h1:", "sections:[{angle:", ",", "Dùng ngoài trời được không?"]}
    assert Outline.model_validate(outline).faq == ["Băng dính vải chống nước không?", "Dùng ngoài trời được không?"]

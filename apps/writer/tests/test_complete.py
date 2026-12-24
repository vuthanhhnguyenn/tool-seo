"""The pass that adds what a finished article still lacks."""
import json

from test_draft import ready, report, run_refine

from writer.brief import suggest_queries
from writer.complete import CompleteEdit, apply_complete, focus_uses, missing_focus
from writer.keywords import product_name
from writer.outline_service import OutlineService
from writer.parts import Part

TEXT = "Loại này bám chắc trên 3 bề mặt. Bạn không nên kéo quá căng."


def edit(quote, replacement, index=0):
    return CompleteEdit(section_index=index, quote=quote, replacement=replacement)


def applied(*edits):
    parts, count = apply_complete([Part(index=0, text=TEXT, complete=True)], edits)
    return parts[0].text, count


def test_only_additions_that_keep_the_facts_are_applied():
    first, second = "Loại này bám chắc trên 3 bề mặt.", "Bạn không nên kéo quá căng."
    text, count = applied(edit(first, "Băng dính vải bám chắc trên 3 bề mặt, chẳng hạn sàn gỗ."))
    assert count == 1 and "sàn gỗ" in text
    for bad in ("Băng dính vải bám chắc trên 5 bề mặt.",            # a changed number
                "Băng dính vải bám chắc trên 3 bề mặt, dày 70 micron.",  # an invented one
                "Băng dính vải bám chắc.",                          # a lost one
                "Cam kết bám chắc trên 3 bề mặt.",
                "Xem [tại đây](https://x.vn), bám chắc trên 3 bề mặt.",
                "Bám chắc trên 3 bề mặt. " + "Rất dài " * 40):
        assert applied(edit(first, bad)) == (TEXT, 0), bad
    assert applied(edit(second, "Bạn nên kéo quá căng băng dính vải."))[1] == 0
    assert applied(edit("Không có câu này.", "Câu mới."))[1] == 0


def test_missing_focus_reads_the_rule_message():
    def low(text):
        return {"findings": [{"ruleId": "WR-65", "level": "W", "message": text}]}
    assert missing_focus(low("Mật độ từ khóa 0,32% (3 lần), nên 0,5–1,5%, tức 5–14 lần")) == (2, 11)
    assert missing_focus(low("Mật độ từ khóa 2,1% (20 lần), nên 0,5–1,5%, tức 5–14 lần")) is None
    assert missing_focus({"findings": []}) is None


def test_every_section_gets_its_share_of_the_keyword():
    assert focus_uses("cách chọn băng dính vải", 1500, 6) == [2, 2, 2, 1, 1, 1]
    assert focus_uses("thùng carton", 1500, 6) == [0] * 6


def test_product_name_drops_the_question():
    assert product_name("cách chọn băng dính vải") == "băng dính vải"
    assert product_name("băng dính dán thùng") == "băng dính dán thùng"
    assert "giá băng dính vải" in suggest_queries("cách chọn băng dính vải")
    assert len(suggest_queries("cách chọn băng dính vải")) <= 6


def test_generate_adds_the_missing_keyword_then_image_ideas(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Loại này bền."], ["Mục hai."], ["Mở bài."]]
    low = report("W")
    low["findings"][0].update(ruleId="WR-65", message="Mật độ từ khóa 0,1% (1 lần), nên 0,5–1,5%, tức 2–5 lần")
    be.article_reports = [low, report() | {"findings": []}]
    image = {"shot": "Thùng trên bàn", "alt": "Thùng carton trên bàn", "caption": "Thùng", "filename": "thung.jpg"}
    llm.answers = [
        {"edits": []},
        {"edits": [{"sectionIndex": 0, "quote": "Loại này bền.", "replacement": "Thùng carton 3 lớp bền."}]},
        {"edits": [{"sectionIndex": 0, "quote": "Loại này bền.", "replacement": "Thùng carton bền."}]},
        {"images": [image | {"sectionIndex": i} for i in (-1, 0, 1)]},
    ]
    llm.answers.pop(1)
    got, _ = run_refine(llm, store, be, article)
    assert got[-1][0] == "done", json.dumps(got, ensure_ascii=False)[-500:]
    detail = got[-1][1]["detail"]
    assert detail["draft"]["draft"]["sections"][0]["text"] == "Thùng carton bền."
    assert [i["sectionIndex"] for i in detail["images"]] == [-1, 0, 1]


def test_links_are_topped_up_to_three_but_never_where_the_user_chose():
    def page(n, title):
        return {"targetId": f"post:{n}", "title": title, "url": f"https://x.vn/{n}", "kind": "post"}
    pages = [page(1, "Cắt băng dính vải"), page(2, "Tẩy keo băng dính"), page(3, "Độ dày băng dính"), page(4, "Băng dính in logo")]
    sections = [{"heading": "Chọn băng dính vải", "linkTargets": []}, {"heading": "Thử băng dính", "linkTargets": []},
                {"heading": "Băng dính đã chọn", "linkTargets": []}]
    service = OutlineService.__new__(OutlineService)
    service._top_up_links(pages, sections, {"bang dinh da chon": []})
    assert [len(s["linkTargets"]) for s in sections] == [2, 1, 0]

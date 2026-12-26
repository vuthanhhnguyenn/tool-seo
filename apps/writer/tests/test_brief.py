"""Brief theo đặc tả §6.2: dữ liệu đối thủ, catalog tham khảo và bộ từ khóa của bài."""

import pytest
from fakes import FakeBe  # noqa: F401  (fixture `be` là FakeBe)

from writer.brief import UNREADABLE, build_brief
from writer.models import OutlineBrief


def article(**extra):
    return {
        "id": 1, "focus_keyword": "thùng carton", "secondary": [], "questions": [],
        "group_id": 36, "intent": "commercial", "page_type": "blog",
        "facts": "", "competitor_run_id": None,
    } | extra


@pytest.fixture
def knowledge(tmp_path):
    folder = tmp_path / "tai-lieu"
    folder.mkdir()
    (folder / "hop-carton.md").write_text("Từ khóa: thùng carton, hộp carton\nThùng carton 3 lớp, dày 3 mm.", encoding="utf-8")
    (folder / "bang-keo.md").write_text("Từ khóa: băng keo\nBăng keo trong, 4,7 cm.", encoding="utf-8")
    return str(folder)


def test_brief_uses_competitor_topics_and_headings(store, be, knowledge):
    be.handoffs[7] = {
        "clusterId": None, "clusterName": "", "intent": None, "focusKeyword": "thùng carton",
        "secondaryKeywords": [], "missingTopics": [], "suggestedH2H3": [], "evidenceUrls": [],
        "priorities": [], "sources": [],
        "mandatoryTopics": ["Cách dán băng keo cho thùng"],
        "opportunities": ["Thùng chống sốc cho đồ dễ vỡ"],
    }
    be.reports[7] = {
        "pages": [{"wordCount": 1200}, {"wordCount": None}, {"wordCount": 900}],
        "sections": [
            {"tag": "h2", "text": "Các loại thùng carton"},
            {"tag": "h1", "text": "Thùng carton"},
            {"tag": "h2", "text": "các loại thùng carton"},
            {"tag": "h3", "text": "Thùng 5 lớp"},
        ],
        "domainKeywords": [{"keyword": "thùng carton giá bao nhiêu", "searchVolume": 500}],
    }
    be.semantics[7] = {"items": [
        {"term": "sóng B", "kind": "lsi", "selected": True},
        {"term": "định lượng giấy", "kind": "lsi", "selected": False},
        {"term": "thùng 5 lớp sóng C", "kind": "semantic", "selected": True},
    ]}
    be.suggestions = ["cách chọn thùng carton đựng đồ"]

    brief, catalog, catalog_text, _ = build_brief(store, be, article(competitor_run_id=7), [], knowledge)

    # Ý bắt buộc từ mandatoryTopics (Y1...), cơ hội đi kèm (O1...).
    assert brief["requiredIdeas"] == [
        {"id": "Y1", "text": "Cách dán băng keo cho thùng"},
        {"id": "O1", "text": "Thùng chống sốc cho đồ dễ vỡ"},
    ]
    assert brief["competitorWordCounts"] == [1200, 900]
    # Chỉ heading H2/H3, bỏ trùng sau khi bỏ dấu.
    assert brief["competitorHeadings"] == ["Các loại thùng carton", "Thùng 5 lớp"]
    lsi, semantic = brief["keywordSet"]["lsi"], brief["keywordSet"]["semantic"]
    assert [k["keyword"] for k in lsi] == ["sóng B"]
    assert [k["keyword"] for k in semantic] == ["thùng 5 lớp sóng C"]
    assert all(k["source"] == "competitor" for k in lsi + semantic)
    # Từ khóa dài: cụm đối thủ có lượt tìm đứng trước cụm từ gợi ý.
    long_tail = brief["keywordSet"]["longTail"]
    assert [k["keyword"] for k in long_tail] == ["thùng carton giá bao nhiêu", "cách chọn thùng carton đựng đồ"]
    assert (long_tail[0]["source"], long_tail[0]["volume"]) == ("competitor", 500)
    assert OutlineBrief.model_validate(brief)  # brief đúng hợp đồng OutlineBrief

    assert catalog and set(catalog[0]) == {"name", "text"}  # tài liệu tham khảo, không còn id trích dẫn
    assert "Thùng carton 3 lớp" in catalog_text
    assert ("handoff", 7) in be.competitor_calls
    assert ("report", 7) in be.competitor_calls
    assert ("semantic", 7) in be.competitor_calls


def test_brief_without_run(store, be, knowledge):
    brief, _, _, _ = build_brief(store, be, article(), ["Heading cũ"], knowledge)
    assert brief["requiredIdeas"] == []
    assert brief["competitorWordCounts"] == [] and brief["competitorHeadings"] == []
    assert brief["keywordSet"] == {"longTail": [], "lsi": [], "semantic": []}
    assert brief["lockedHeadings"] == ["Heading cũ"]
    assert "competitorStatus" not in brief
    assert be.competitor_calls == []  # không có lượt đối thủ thì không đọc gì cả
    # Gợi ý tìm kiếm vẫn chạy cho từ khóa chính và 4 tiền tố.
    assert be.suggest_calls == [["thùng carton", "giá thùng carton", "cách thùng carton",
                                 "loại thùng carton", "mua thùng carton"]]
    assert OutlineBrief.model_validate(brief)


def test_brief_when_handoff_404_or_409(store, be, knowledge):
    # Lượt bị xóa (404 ở cả hai đầu): brief vẫn dựng được, kèm một dòng trạng thái.
    brief, _, _, _ = build_brief(store, be, article(competitor_run_id=9), [], knowledge)
    assert brief["competitorStatus"] == UNREADABLE
    assert brief["requiredIdeas"] == []
    assert brief["competitorWordCounts"] == [] and brief["competitorHeadings"] == []
    assert ("semantic", 9) not in be.competitor_calls  # lượt đã mất thì không đọc từ khóa ngữ nghĩa
    assert OutlineBrief.model_validate(brief)

    # Handoff 409 (chưa có so sánh/insight) nhưng report đọc được: dùng phần report, không báo lỗi.
    be.handoffs[3] = None
    be.reports[3] = {"pages": [{"wordCount": 800}], "sections": [], "domainKeywords": []}
    brief, _, _, _ = build_brief(store, be, article(competitor_run_id=3), [], knowledge)
    assert brief["requiredIdeas"] == []
    assert brief["competitorWordCounts"] == [800]
    assert "competitorStatus" not in brief


def test_references_come_from_matching_files(store, be, knowledge):
    # Tài liệu được chọn theo từ khóa chính và phụ; không có tài liệu khớp thì không có gì để tham khảo.
    brief, docs, text, _ = build_brief(store, be, article(), [], knowledge)
    assert brief["references"] == ["Phiếu sản phẩm", "hop-carton"]
    assert docs[1] == {"name": "hop-carton", "text": "Thùng carton 3 lớp, dày 3 mm."}
    assert text.endswith("hop-carton\nThùng carton 3 lớp, dày 3 mm.")

    brief, _, _, _ = build_brief(store, be, article(focus_keyword="băng keo", secondary=["băng dính"]), [], knowledge)
    assert brief["references"] == ["Phiếu sản phẩm", "bang-keo"]

    brief, docs, text, _ = build_brief(store, be, article(focus_keyword="pallet gỗ"), [], knowledge)
    assert brief["references"] == [] and docs == [] and text == ""
    assert OutlineBrief.model_validate(brief)


def test_one_intent_line_is_unchanged():
    from writer.context import intent_line, request_data
    one = article(style={})
    assert intent_line(one) == "commercial"
    assert intent_line(one | {"intents": ["commercial"], "intent_layout": "mixed"}) == "commercial"
    brief = {"hasContactChannel": False, "lockedHeadings": []}
    assert "Ý định tìm kiếm: commercial\n" in request_data(one | {"notes": ""}, brief)


def test_several_intents_line_names_them_and_the_layout():
    from writer.context import intent_line, request_data
    two = article(style={}, notes="", intents=["commercial", "transactional"])
    assert intent_line(two | {"intent_layout": "blocks"}) == "commercial + transactional. Bố cục: chia khối theo intent"
    assert intent_line(two | {"intent_layout": "mixed"}) == "commercial + transactional. Bố cục: trộn đều"
    brief = {"hasContactChannel": False, "lockedHeadings": []}
    assert "Ý định tìm kiếm: commercial + transactional. Bố cục: trộn đều" in request_data(two | {"intent_layout": "mixed"}, brief)


def test_brief_carries_the_intents_and_layout(store, be, knowledge):
    brief, _, _, _ = build_brief(store, be, article(intents=["commercial", "informational"], intent_layout="mixed"), [], knowledge)
    assert (brief["intent"], brief["intents"], brief["intentLayout"]) == ("commercial", ["commercial", "informational"], "mixed")
    assert OutlineBrief.model_validate(brief).intents == ["commercial", "informational"]
    old, _, _, _ = build_brief(store, be, article(), [], knowledge)
    assert (old["intents"], old["intentLayout"]) == (["commercial"], "blocks")


def test_reference_uses_research_mode_independent_of_page_type(be):
    from writer.brief import reference
    from writer.research_service import make_evidence_record

    evidence = make_evidence_record("web", "Nguồn", "Chất liệu giấy", "https://example.com")
    assert evidence
    article_data = article(page_type="product", research_mode=True, research={
        "facts": [{"text": "Chất liệu giấy", "sourceUrl": evidence["url"], "evidenceId": evidence["id"]}],
        "evidence": [evidence],
    })
    docs, text, facts = reference(be, article_data, "missing")
    assert docs[0]["name"] == f"web [{evidence['id']}]: Nguồn"
    assert docs[0]["evidenceId"] == evidence["id"]
    assert text == "Chất liệu giấy\nTrích nguyên văn từ nguồn đã đọc:\nChất liệu giấy" and facts == ""


def test_render_facts_puts_products_after_company_and_changes_nothing_without_them():
    from writer.context import render_facts

    base = render_facts({"facts": "Giao 2 ngày"}, {"brand": "Hupuna", "contact": "0987"})
    assert base == "Thông tin của Hupuna cho bài này:\nGiao 2 ngày\n\nThông tin công ty:\nThương hiệu: Hupuna\nLiên hệ: 0987"
    with_products = render_facts(
        {"facts": "Giao 2 ngày"}, {"brand": "Hupuna", "contact": "0987"},
        [{"id": 1, "name": "Hộp A", "url": "u", "price": "1000", "syncedAt": "2026-12-14T08:00:00Z"}],
    )
    assert with_products.startswith(base + "\n\nSản phẩm trên website Hupuna")
    assert render_facts({"facts": ""}, {}, []) == ""

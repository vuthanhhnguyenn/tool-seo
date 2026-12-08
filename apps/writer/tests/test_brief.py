"""Brief theo đặc tả §6.2: dữ liệu đối thủ, catalog tham khảo và bộ từ khóa của bài."""

from fakes import FakeBe  # noqa: F401  (fixture `be` là FakeBe)

from writer.brief import UNREADABLE, build_brief
from writer.models import OutlineBrief


def article(**extra):
    return {
        "id": 1, "focus_keyword": "thùng carton", "secondary": [], "questions": [],
        "group_id": 36, "intent": "commercial", "page_type": "blog",
        "facts": "", "competitor_run_id": None,
    } | extra


def test_brief_uses_competitor_topics_and_headings(store, be):
    be.handoffs[7] = {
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

    brief, catalog, catalog_text = build_brief(store, be, article(competitor_run_id=7), [])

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

    assert catalog and set(catalog[0]) == {"name", "text"}  # catalog tham khảo, không còn id trích dẫn
    assert "Hộp carton" in catalog_text
    assert ("handoff", 7) in be.competitor_calls
    assert ("report", 7) in be.competitor_calls
    assert ("semantic", 7) in be.competitor_calls


def test_brief_without_run(store, be):
    brief, _, _ = build_brief(store, be, article(), ["Heading cũ"])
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


def test_brief_when_handoff_404_or_409(store, be):
    # Lượt bị xóa (404 ở cả hai đầu): brief vẫn dựng được, kèm một dòng trạng thái.
    brief, _, _ = build_brief(store, be, article(competitor_run_id=9), [])
    assert brief["competitorStatus"] == UNREADABLE
    assert brief["requiredIdeas"] == []
    assert brief["competitorWordCounts"] == [] and brief["competitorHeadings"] == []
    assert ("semantic", 9) not in be.competitor_calls  # lượt đã mất thì không đọc từ khóa ngữ nghĩa
    assert OutlineBrief.model_validate(brief)

    # Handoff 409 (chưa có so sánh/insight) nhưng report đọc được: dùng phần report, không báo lỗi.
    be.handoffs[3] = None
    be.reports[3] = {"pages": [{"wordCount": 800}], "sections": [], "domainKeywords": []}
    brief, _, _ = build_brief(store, be, article(competitor_run_id=3), [])
    assert brief["requiredIdeas"] == []
    assert brief["competitorWordCounts"] == [800]
    assert "competitorStatus" not in brief


def test_catalog_ranked_and_capped_at_12(store, be):
    be.product_list = [
        {"id": 1, "name": "Thùng carton nâu", "attributes": [], "description": "x" * 900},
        *[
            {"id": i, "name": f"Hộp giấy đựng {i}", "attributes": [], "description": ""}
            for i in range(2, 13)
        ],
        {"id": 13, "name": "Thùng", "attributes": [], "description": ""},  # chỉ khớp 1 từ
        {"id": 14, "name": "Băng keo trong", "attributes": [], "description": ""},  # 0 từ
        {"id": 15, "name": "Màng PE", "attributes": [], "description": ""},  # 0 từ
    ]

    brief, catalog, catalog_text = build_brief(store, be, article(secondary=["hộp giấy"]), [])

    # 12 sản phẩm khớp 2 từ (không dấu) giữ nguyên thứ tự nhập; mô tả cắt 400 ký tự.
    assert len(catalog) == 12
    assert catalog[0]["name"] == "Thùng carton nâu"
    assert catalog[0]["text"].endswith("x" * 400) and not catalog[0]["text"].endswith("x" * 401)
    assert "Thùng" not in [c["name"] for c in catalog]
    assert "Băng keo trong" not in [c["name"] for c in catalog]
    assert f"Thùng carton nâu\n{'x' * 400}" in catalog_text

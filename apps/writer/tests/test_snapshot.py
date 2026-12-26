from copy import deepcopy

from fakes import FakeBe, FakeLlm, outline, report, section
from writer.be_client import BeError
from writer.outline_service import OutlineService
from writer.research_service import build_topic_snapshot, snapshot_hash
from writer.source_reader import SourceReadError


def topic(**extra):
    return {
        "focusKeyword": "thùng carton",
        "secondaryKeywords": ["hộp carton"],
        "questions": [],
        "groupId": 36,
        "intent": "commercial",
        "pageType": "blog",
    } | extra


def test_snapshot_hash_sorts_object_keys_but_keeps_array_order():
    assert snapshot_hash({"a": 1, "b": 2}) == snapshot_hash({"b": 2, "a": 1})
    assert snapshot_hash({"a": [1, 2]}) != snapshot_hash({"a": [2, 1]})


def test_snapshot_content_is_copied_and_voice_time_and_outline_version_do_not_change_id():
    import hashlib

    excerpt = "Hộp carton có nhiều lớp giấy."
    version = hashlib.sha256(f"catalog\n\n{excerpt}".encode("utf-8")).hexdigest()
    evidence = [{
        "id": "ev_" + version[:16], "kind": "catalog", "title": "hop-carton", "url": None,
        "excerpt": excerpt, "capturedAt": "2026-12-13T01:00:00+00:00", "sourceVersion": version,
    }]
    doc = {
        "outline": outline("Chọn thùng carton") | {"focusKeyword": "thùng carton"},
        "chosenTitle": 0,
        "brief": {"intent": "commercial", "pageType": "blog"},
    }
    doc["outline"]["sections"][0]["sourceIds"] = []
    source = topic(voice="tu_van", sourceSnapshot={
        "title": "Bài cũ", "metaDescription": "Mô tả", "slug": "bai-cu", "wordCount": 40,
        "headings": [], "fetchedAt": "2026-12-13T01:00:00+00:00",
    })
    first = build_topic_snapshot(source, doc, evidence, outline_version_id=4)
    evidence[0]["excerpt"] = "Nguồn đã đổi sau khi chụp."
    source["sourceSnapshot"]["title"] = "Nguồn đã đổi"
    source["voice"] = "chuyen_gia"

    second = build_topic_snapshot(
        topic(voice="chuyen_gia", sourceSnapshot={
            "title": "Bài cũ", "metaDescription": "Mô tả", "slug": "bai-cu", "wordCount": 40,
            "headings": [], "fetchedAt": "2026-12-14T01:00:00+00:00",
        }),
        doc,
        [{**evidence[0], "excerpt": excerpt, "capturedAt": "2026-12-14T01:00:00+00:00"}],
        outline_version_id=9,
    )

    assert first["snapshotId"] == second["snapshotId"]
    assert first["digest"] == second["digest"]
    assert first["evidence"][0]["excerpt"] == excerpt
    assert first["sourceSnapshot"]["title"] == "Bài cũ"


def test_store_persists_a_snapshot_with_its_outline_version_id():
    import mongomock

    from writer.research_service import build_topic_snapshot, validate_topic_snapshot
    from writer.store import Store

    store = Store(mongomock.MongoClient().db)
    article_id = store.create_article({"focus_keyword": "thùng carton", "group_id": 36}, "u@x")
    doc = {
        "outline": outline("Chọn thùng carton") | {"focusKeyword": "thùng carton"},
        "chosenTitle": 0,
        "brief": {"intent": "commercial", "pageType": "blog"},
    }
    doc["outline"]["sections"][0]["sourceIds"] = []
    snapshot = build_topic_snapshot(topic(), doc, [])
    version_id = store.add_version(
        article_id, "outline", {**doc, "snapshot": snapshot}, None, "ai", "snapshot", "u@x",
    )
    snapshot["title"] = "Thay đổi ở bộ nhớ gọi"

    saved = store.get_version(version_id)["content"]["snapshot"]
    assert saved["outlineVersionId"] == version_id
    assert saved["title"] == "T1"
    assert validate_topic_snapshot(saved)["snapshotId"] == saved["snapshotId"]
    store.save_topic_snapshot(saved)
    changed = deepcopy(saved) | {"title": "nội dung mới"}
    assert store.save_topic_snapshot(changed)["title"] == "T1"
    assert store.get_topic_snapshot(saved["snapshotId"])["title"] == "T1"


def test_freeze_is_reused_for_another_voice_after_sources_change(store, be, llm, settings):
    be.targets = [{
        "id": "product:7", "title": "Thùng carton 5 lớp", "url": "https://hupuna.com/thung-5-lop/",
        "kind": "product", "summary": "Thùng carton 5 lớp.", "purpose": "Đóng gói hàng hóa",
        "evidenceId": "ev_not_in_snapshot",
    }]
    answer = outline("Chọn thùng carton")
    answer["sections"][0]["sourceIds"] = []
    llm.answers = [answer]
    service = OutlineService(store, be, llm, settings.knowledge_dir, settings)

    first = service.prepare_topic(topic())
    assert first["status"] == "ready"
    frozen = deepcopy(first["snapshot"])
    original_id = first["snapshotId"]
    assert frozen["sections"][0]["targets"] == [{
        "targetId": "product:7", "title": "Thùng carton 5 lớp", "url": "https://hupuna.com/thung-5-lop/",
        "kind": "product", "summary": "Thùng carton 5 lớp.", "purpose": "Đóng gói hàng hóa",
    }]

    be.targets = BeError("catalog changed")
    reused = service.prepare_topic({"snapshotId": original_id, "voice": "chuyen_gia"})
    assert reused["status"] == "ready"
    assert reused["snapshotId"] == original_id
    assert reused["snapshot"] == frozen
    assert be.link_calls == [["thùng carton"], ["thùng carton", "hộp carton"]]
    assert len(llm.asked) == 1


def test_catalog_database_is_the_link_target_fallback(store, be, llm, settings):
    be.targets = BeError("link targets unavailable")
    be.products_data = [{
        "id": 7, "name": "Thùng carton 5 lớp", "url": "https://hupuna.com/thung-5-lop/",
        "description": "Mô tả trong catalog.", "purpose": "Đóng gói hàng hóa",
    }]
    answer = outline("Chọn thùng carton 5 lớp")
    answer["sections"][0]["sourceIds"] = []
    llm.answers = [answer]
    service = OutlineService(store, be, llm, settings.knowledge_dir, settings)

    result = service.prepare_topic(topic())
    assert result["status"] == "ready"
    target = result["snapshot"]["sections"][0]["targets"][0]
    assert target["targetId"] == "product:7"
    assert target["summary"] == "Mô tả trong catalog."
    assert target["purpose"] == "Đóng gói hàng hóa"
    assert be.link_calls == [["thùng carton"], ["thùng carton", "hộp carton"]]


def test_site_product_prices_are_frozen_in_the_company_evidence_without_site_copy(store, be, llm, settings):
    be.products_data = [{
        "id": 7, "name": "Thùng carton 5 lớp", "url": "https://hupuna.com/thung-5-lop/",
        "price": "12000", "syncedAt": "2026-12-14T08:00:00.000Z", "attributes": [], "description": "",
    }]
    answer = outline("Chọn thùng carton 5 lớp")
    answer["sections"][0]["sourceIds"] = []
    llm.answers = [answer]
    service = OutlineService(store, be, llm, settings.knowledge_dir, settings)

    result = service.prepare_topic(topic())
    company = [e for e in result["snapshot"]["evidence"] if e["kind"] == "company"]
    assert len(company) == 1 and "Giá: 12.000đ" in company[0]["excerpt"]
    assert "Mô tả" not in company[0]["excerpt"]


def test_unknown_evidence_id_is_quarantined(store, be, llm, settings):
    answer = outline("Chọn thùng carton")
    answer["sections"][0]["sourceIds"] = ["ev_unknown"]
    llm.answers = [answer]
    service = OutlineService(store, be, llm, settings.knowledge_dir, settings)

    result = service.prepare_topic(topic())
    assert result["status"] == "needs_review"
    assert result["snapshotId"] is None
    assert "UNKNOWN_EVIDENCE" in result["reasons"]
    assert be.outline_calls == []


def test_rewrite_url_failure_keeps_page_type_and_is_quarantined(monkeypatch, store, be, llm, settings):
    from writer import outline_service

    class BrokenReader:
        def __init__(self, settings):
            pass

        def read(self, url):
            raise SourceReadError("URL không đọc được")

    monkeypatch.setattr(outline_service, "SourceReader", BrokenReader)
    service = OutlineService(store, be, llm, settings.knowledge_dir, settings)
    result = service.prepare_topic(topic(pageType="rewrite", sourceUrl="https://hupuna.com/bai-cu/"))

    assert result["status"] == "needs_review"
    assert result["snapshotId"] is None
    assert "SOURCE_ERROR" in result["reasons"]
    assert result["pageType"] == "rewrite"
    assert llm.asked == []


def test_selected_outline_version_keeps_its_chosen_title(store, be, llm, settings):
    article_id = store.create_article({"focus_keyword": "thùng carton", "group_id": 36}, "u@x")
    answer = outline("Chọn thùng carton")
    answer["sections"][0]["sourceIds"] = []
    doc = {
        "outline": answer,
        "chosenTitle": 1,
        "brief": {"intent": "commercial", "pageType": "blog", "requiredIdeas": []},
        "evidence": [],
    }
    version_id = store.add_version(article_id, "outline", doc, report(), "ai", "saved", "u@x")
    service = OutlineService(store, be, llm, settings.knowledge_dir, settings)

    result = service.prepare_topic({"outlineVersionId": version_id})
    assert result["status"] == "ready"
    assert result["snapshot"]["title"] == "T2"
    assert result["snapshot"]["outlineVersionId"] == version_id
    assert llm.asked == []


def test_missing_required_idea_is_quarantined(store, be, llm, settings):
    article_id = store.create_article({"focus_keyword": "thùng carton", "group_id": 36}, "u@x")
    answer = outline("Chọn thùng carton")
    answer["sections"][0]["sourceIds"] = []
    doc = {
        "outline": answer,
        "chosenTitle": 0,
        "brief": {"intent": "commercial", "pageType": "blog", "requiredIdeas": [{"id": "Y1", "text": "độ bền"}]},
        "evidence": [],
    }
    version_id = store.add_version(article_id, "outline", doc, report(), "ai", "saved", "u@x")
    service = OutlineService(store, be, llm, settings.knowledge_dir, settings)

    result = service.prepare_topic({"outlineVersionId": version_id})
    assert result["status"] == "needs_review"
    assert result["snapshotId"] is None
    assert result["reasons"] == ["MISSING_REQUIRED_IDEAS"]


def test_prepare_topic_runs_at_most_one_safe_outline_fix(store, be, llm, settings):
    initial, fixed = outline("Dàn ý ban đầu"), outline("Dàn ý đã sửa")
    initial["sections"][0]["sourceIds"] = []
    fixed["sections"][0]["sourceIds"] = []
    llm.answers = [initial, fixed]
    be.outline_reports = [report("H"), report()]
    service = OutlineService(store, be, llm, settings.knowledge_dir, settings)

    result = service.prepare_topic(topic())
    assert result["status"] == "ready"
    assert [task for task, _, _ in llm.asked] == ["outline", "outline-fix"]
    assert len(be.outline_calls) == 2
    assert result["snapshot"]["outline"]["sections"][0]["heading"] == "Dàn ý đã sửa"


def test_targets_are_kept_on_the_matching_sections(store, be, llm, settings):
    be.targets = [
        {"id": "product:7", "title": "Thùng carton 5 lớp", "url": "https://hupuna.com/5-lop/", "kind": "product"},
        {"id": "post:21", "title": "Băng keo in logo dán thùng carton", "url": "https://hupuna.com/bang-keo-in-logo/", "kind": "post"},
    ]
    answer = outline("Thùng carton 5 lớp", "Băng keo in logo")
    answer["sections"] = [section("Thùng carton 5 lớp"), section("Băng keo in logo")]
    for item in answer["sections"]:
        item["sourceIds"] = []
    llm.answers = [answer]
    service = OutlineService(store, be, llm, settings.knowledge_dir, settings)

    result = service.prepare_topic(topic())
    sections = result["snapshot"]["sections"]
    assert [[item["targetId"] for item in section["targets"]] for section in sections] == [
        ["product:7"], ["post:21"],
    ]
    assert be.link_calls == [["thùng carton"], ["thùng carton", "hộp carton"]]

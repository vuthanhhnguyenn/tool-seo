import json
import threading

import pytest
from fakes import HEADERS, FakeLlm, events, outline, report, section, sent


def section_with_format(heading, fmt):
    return section(heading) | ({"format": fmt} if fmt else {})

from writer import sse
from writer.be_client import BeError
from writer.brief import UNREADABLE
from writer.llm import LlmError, LlmIncomplete


class RecordingLlm(FakeLlm):
    """FakeLlm không lưu giới hạn token; lớp này lưu thêm để biết mỗi lần gọi nhỏ đến đâu."""

    def __init__(self):
        super().__init__()
        self.budgets = []

    def json_call(self, task, prompt, cached, user, schema, max_tokens):
        self.budgets.append((task, max_tokens))
        return super().json_call(task, prompt, cached, user, schema, max_tokens)


@pytest.fixture
def llm():
    return RecordingLlm()


def create(client, **extra):
    body = {"focusKeyword": "thùng carton", "groupId": 36, "secondaryKeywords": [" hộp ", ""]} | extra
    response = client.post("/writing/articles", json=body, headers=HEADERS)
    assert response.status_code == 200, response.text
    return response.json()


def generate(client, article_id):
    return events(client.post(f"/writing/articles/{article_id}/outline/generate", headers=HEADERS))


def fix_outline(client, article_id):
    return events(client.post(f"/writing/articles/{article_id}/outline/fix", headers=HEADERS))


def test_freezes_only_current_approved_outline_for_batch_without_another_model_call(client, store, llm):
    article_id = create(client)["id"]
    llm.answers = [outline("Hướng dẫn đo thùng carton", "Bảo quản hàng hóa")]
    ready = next(body["detail"] for name, body in generate(client, article_id) if name == "done")
    version_id = ready["outlineVersionId"]
    path = f"/writing/articles/{article_id}/outline"
    body = {"outlineVersionId": version_id}

    assert client.post(path + "/snapshot", headers=HEADERS, json=body).status_code == 409
    assert client.post(path + "/approve", headers=HEADERS).status_code == 200
    assert client.post(path + "/snapshot", headers=HEADERS, json={"outlineVersionId": version_id + 1}).status_code == 409

    response = client.post(path + "/snapshot", headers=HEADERS, json=body)
    assert response.status_code == 200, response.text
    frozen = response.json()
    assert frozen["focusKeyword"] == "thùng carton"
    snapshot = store.get_live_topic_snapshot(frozen["snapshotId"])
    assert snapshot["outlineVersionId"] == version_id
    assert client.post(path + "/snapshot", headers=HEADERS, json=body).json() == frozen
    assert len(llm.asked) == 1
    assert store.get_article(article_id)["outline_version_id"] == version_id

    approved = store.get_version(version_id)
    edited_id = store.add_version(article_id, "outline", approved["content"], approved["report"], "user", "Sửa", "u@x")
    store.update_article(article_id, status="draft", outline_version_id=edited_id)
    rejected = client.post(path + "/snapshot", headers=HEADERS, json={"outlineVersionId": edited_id})
    assert rejected.status_code == 409
    assert rejected.json()["code"] == "OUTLINE_NOT_APPROVED"


@pytest.mark.parametrize("allow_h3", [True, False])
def test_outline_includes_three_safe_hupuna_samples_and_omits_the_source(client, be, llm, store, allow_h3):
    article_id = create(client, style={"allowH3": allow_h3})["id"]
    source = "https://hupuna.com/bai-0"
    store.update_article(
        article_id, source_url=source, page_type="rewrite",
        source_json=json.dumps({"url": source}), research={"facts": []},
    )
    be.outlines = [
        {
            "title": f"Mẫu {i}",
            "url": f"https://hupuna.com/bai-{i}/",
            "headings": [
                {"level": 2, "text": "Chọn thùng < 5 lớp"},
                {"level": 3, "text": "Đóng hàng nhẹ"},
            ],
        }
        for i in range(5)
    ]
    llm.answers = [outline("Chọn thùng carton")]
    generate(client, article_id)
    sample = sent(llm.asked[0]).split("<heading_bai_hupuna>\n")[1].split("\n</heading_bai_hupuna>")[0]
    assert [line for line in sample.splitlines() if line.startswith("Bài:")] == [
        "Bài: Mẫu 1", "Bài: Mẫu 2", "Bài: Mẫu 3",
    ]
    assert sample.count("H2 Chọn thùng ‹ 5 lớp") == 3
    assert "<" not in sample
    assert sample.count("  H3 Đóng hàng nhẹ") == (3 if allow_h3 else 0)


@pytest.mark.parametrize("samples", [[], BeError("API cũ", 404)])
def test_outline_omits_sample_tag_without_hupuna_outlines(client, be, llm, samples):
    be.outlines = samples
    llm.answers = [outline("Chọn thùng carton")]
    generate(client, create(client)["id"])
    assert "<heading_bai_hupuna>" not in sent(llm.asked[0])


def test_idea_links_are_selected_before_outline_and_bound_by_id(client, be, llm):
    be.targets = [
        {"id": "post:1", "title": "Đo kích thước thùng carton", "url": "https://hupuna.com/do", "kind": "post"},
        {"id": "post:2", "title": "Trang đã bỏ về thùng carton", "url": "https://hupuna.com/bo", "kind": "post"},
    ]
    preview = client.post("/writing/articles/idea-links", json={"focusKeyword": "thùng carton"}, headers=HEADERS)
    assert [t["targetId"] for t in preview.json()] == ["post:1", "post:2"]
    article = create(client, ideaLinkUrls=["https://hupuna.com/do"])
    be.targets = []
    answer = outline("Chọn bao bì", "Kiểm tra độ vừa vặn")
    answer["sections"][0]["linkTargetIds"] = ["post:2"]
    answer["sections"][1]["linkTargetIds"] = ["post:1"]
    llm.answers = [answer]
    detail = generate(client, article["id"])[-1][1]["detail"]
    question = sent(llm.asked[0])
    assert "Đo kích thước" in question and "linkTargetIds" in question and "Trang đã bỏ" not in question
    first, second = detail["outline"]["outline"]["sections"]
    assert first["linkTargets"] == []
    assert second["linkTargets"][0]["url"] == "https://hupuna.com/do"
    assert "linkTargetIds" not in second
    second["linkTargets"] = []
    saved = client.put(f"/writing/articles/{article['id']}/outline", headers=HEADERS, json=detail["outline"])
    assert saved.status_code == 200
    llm.answers = [outline("Đo kích thước khác")]
    regenerated = generate(client, article["id"])[-1][1]["detail"]
    assert "post:1" not in sent(llm.asked[-1])
    assert regenerated["outline"]["outline"]["sections"][0]["linkTargets"] == []


def test_model_cannot_assign_a_different_carton_specification(client, be, llm):
    be.targets = [{"id": "product:5", "title": "Thùng carton 5 lớp",
                   "url": "https://hupuna.com/5-lop", "kind": "product"}]
    article = create(client)
    answer = outline("Thùng carton 3 lớp")
    answer["sections"][0]["linkTargetIds"] = ["product:5"]
    llm.answers = [answer]
    detail = generate(client, article["id"])[-1][1]["detail"]
    assert detail["outline"]["outline"]["sections"][0]["linkTargets"] == []


def test_outline_plans_internal_and_allowed_external_links_before_writing(client, be, llm, settings):
    from writer.draft_service import section_packet

    settings.external_links = '[{"title":"Hướng dẫn đo thùng carton","url":"https://example.org/measuring"}]'
    be.targets = [
        {"id": "post:01", "title": "Cách đo thùng carton", "url": "https://hupuna.com/do-thung", "kind": "post"},
        {"id": "post:02", "title": "Băng keo in logo", "url": "https://hupuna.com/bang-keo", "kind": "post"},
    ]
    article = create(client)
    llm.answers = [outline("Hướng dẫn đo thùng carton", "Bảo quản hàng hóa")]
    detail = next(body["detail"] for name, body in generate(client, article["id"]) if name == "done")
    doc = detail["outline"]
    first, second = doc["outline"]["sections"]
    assert [target["kind"] for target in first["linkTargets"]] == ["external", "post"]
    assert second["linkTargets"] == []
    packet = section_packet(doc, 0)
    assert "Liên kết nội bộ — Cách đo thùng carton" not in packet
    assert "Liên kết ngoài — Hướng dẫn đo thùng carton" not in packet
    assert "example.org" not in packet and "Băng keo in logo" not in packet
    first["linkTargets"] = []
    saved = client.put(f"/writing/articles/{article['id']}/outline", headers=HEADERS, json=doc)
    assert saved.status_code == 200, saved.text
    current = client.get(f"/writing/articles/{article['id']}", headers=HEADERS).json()["outline"]
    assert current["outline"]["sections"][0]["linkTargets"] == []


def test_create_trims_lines_and_survives_a_missing_post_search(client, be, llm):
    be.posts = BeError("404")
    a = create(client)
    assert (a["secondaryKeywords"], a["status"], a["similarTitles"]) == (["hộp"], "new", [])
    be.posts = [{"title": "Thùng carton cũ", "url": "u"}]
    assert create(client)["similarTitles"] == be.posts


def test_outline_keeps_original_when_auto_fix_fails(client, be, llm):
    a = create(client)
    llm.answers = [outline("Mục một"), LlmError("không sửa được")]
    be.outline_reports = [report("H")]
    got = generate(client, a["id"])
    assert got[-1][0] == "done"
    detail = got[-1][1]["detail"]
    assert detail["status"] == "outline_review"
    assert detail["outline"]["outline"]["sections"][0]["heading"] == "Mục một"
    assert detail["outline"]["brief"]["keywordSet"] == {"longTail": [], "lsi": [], "semantic": []}
    assert detail["outlineReport"]["passed"] is False
    # Tối đa một lượt tự sửa, giữ bản gốc nếu lượt sửa lỗi.
    assert [t for t, _, _ in llm.asked] == ["outline", "outline-fix"]
    assert llm.budgets == [("outline", 12000), ("outline-fix", 12000)]
    body = be.outline_calls[-1]
    assert body["useJudge"] is False
    assert "sources" not in body
    assert body["facts"] and body["catalogText"]


def test_cut_outline_retried_once_then_error(client, llm, store):
    a = create(client)
    llm.answers = [LlmIncomplete("dài quá"), LlmIncomplete("vẫn dài")]
    got = generate(client, a["id"])
    assert got[-1] == ("error", {"message": "vẫn dài"})
    assert [t for t, _, _ in llm.asked] == ["outline", "outline"]
    # Lần gọi lại kèm dòng "viết ngắn hơn" của đặc tả §6.3, lần đầu thì chưa có.
    assert "Viết ngắn hơn: angle 1 câu, mỗi ý mustCover dưới 12 từ" in llm.asked[1][1]
    assert "Viết ngắn hơn" not in sent(llm.asked[0])
    # Lần hai vẫn hỏng: báo lỗi, không lưu gì, nhả khóa bài.
    assert store.list_versions(a["id"]) == []
    assert store.try_lock(a["id"])


def test_cut_outline_retry_succeeds_and_saves(client, llm):
    a = create(client)
    llm.answers = [LlmIncomplete("dài quá"), outline("Gọn")]
    got = generate(client, a["id"])
    assert got[-1][0] == "done"
    assert got[-1][1]["detail"]["outline"]["outline"]["sections"][0]["heading"] == "Gọn"


def test_faq_is_the_ai_choice_not_limited_to_paa(client, llm):
    a = create(client, questions=["Thùng carton đựng gì?"])
    llm.answers = [outline("Mục một") | {"faq": ["Thùng carton đựng gì?", "Thùng carton 5 lớp chịu được bao nhiêu kg?"]}]
    detail = generate(client, a["id"])[-1][1]["detail"]
    # PAA chỉ là gợi ý: câu AI chọn ngoài PAA vẫn giữ.
    assert detail["outline"]["outline"]["faq"] == ["Thùng carton đựng gì?", "Thùng carton 5 lớp chịu được bao nhiêu kg?"]


def test_a_faq_section_is_dropped_because_the_faq_has_its_own_block(client, llm):
    a = create(client)
    llm.answers = [outline("Mục một", "Câu hỏi thường gặp về thùng carton", "Mục hai")]
    detail = generate(client, a["id"])[-1][1]["detail"]
    headings = [s["heading"] for s in detail["outline"]["outline"]["sections"]]
    assert headings == ["Mục một", "Mục hai"]


def test_section_format_is_kept_and_left_out_when_unset(client, llm):
    a = create(client)
    first = section_with_format("Các loại thùng", "bang")
    llm.answers = [outline("Mục hai") | {"sections": [first, section_with_format("Mục hai", None)]}]
    sections = generate(client, a["id"])[-1][1]["detail"]["outline"]["outline"]["sections"]
    assert sections[0]["format"] == "bang"
    assert "format" not in sections[1]


def test_entities_fill_semantic_only_when_empty(client, be, llm):
    a = create(client)
    llm.answers = [outline("Mục một") | {"entities": ["sóng B", "định lượng giấy", "thùng 5 lớp"]}]
    detail = generate(client, a["id"])[-1][1]["detail"]
    # Không có lượt đối thủ: nhóm ngữ nghĩa trống, điền từ entities AI đề xuất (nguồn ai).
    assert detail["outline"]["brief"]["keywordSet"]["semantic"] == [
        {"keyword": "sóng B", "source": "ai", "volume": None},
        {"keyword": "định lượng giấy", "source": "ai", "volume": None},
        {"keyword": "thùng 5 lớp", "source": "ai", "volume": None},
    ]

    # Có mục ngữ nghĩa đã tick ở lượt đối thủ: gửi cho planner và giữ nguyên, không đè lên.
    be.handoffs[7] = None  # Lượt đã đọc đối thủ, chưa sinh handoff tổng hợp.
    be.reports[7] = {"pages": [], "sections": [], "domainKeywords": []}
    be.semantics[7] = {"items": [{"term": "thùng 5 lớp sóng C", "kind": "semantic", "selected": True}]}
    b = create(client, competitorRunId=7)
    llm.answers = [outline("Mục hai") | {"entities": ["sóng B"]}]
    detail = generate(client, b["id"])[-1][1]["detail"]
    assert "thùng 5 lớp sóng C" in sent(llm.asked[-1])
    assert detail["outline"]["brief"]["keywordSet"]["semantic"] == [
        {"keyword": "thùng 5 lớp sóng C", "source": "competitor", "volume": None},
    ]


def test_unreadable_competitor_run_is_a_status_event(client, be, llm):
    a = create(client, competitorRunId=9)  # lượt 9 không có trong FakeBe: như bị xóa
    llm.answers = [outline("Mục một")]
    got = generate(client, a["id"])
    messages = [data["message"] for name, data in got if name == "status"]
    assert UNREADABLE in messages
    # Dòng trạng thái chỉ là sự kiện, không nằm trong brief đã lưu.
    detail = got[-1][1]["detail"]
    assert "competitorStatus" not in detail["outline"]["brief"]
    assert detail["outline"]["outline"]["sections"][0]["heading"] == "Mục một"


def test_outline_fix_on_demand_saves_version(client, be, llm, store):
    a = create(client)
    llm.answers = [outline("Gốc một", "Gốc hai"), LlmError("không sửa được")]
    be.outline_reports = [report("H")]
    generate(client, a["id"])
    # Nút "Sửa lỗi bằng AI": một lần outline-fix trên các lỗi đang có, lưu thành phiên bản mới.
    llm.answers = [outline("Đã sửa một", "Đã sửa hai")]
    got = fix_outline(client, a["id"])
    assert got[-1][0] == "done"
    detail = got[-1][1]["detail"]
    assert detail["outline"]["outline"]["sections"][0]["heading"] == "Đã sửa một"
    assert [t for t, _, _ in llm.asked] == ["outline", "outline-fix", "outline-fix"]
    assert "R-0" in llm.asked[2][1]  # các lỗi đang có đi theo vào câu hỏi
    assert be.outline_calls[-1]["useJudge"] is False
    versions = store.list_versions(a["id"])
    assert len(versions) == 2
    assert versions[0]["note"] == "AI sửa lỗi dàn ý"  # phiên bản mới nhất đứng đầu
    # Hết lỗi chặn: từ chối, không gọi AI, không thêm phiên bản.
    llm.answers = []
    got = fix_outline(client, a["id"])
    assert got[-1][0] == "error"
    assert [t for t, _, _ in llm.asked] == ["outline", "outline-fix", "outline-fix"]
    assert len(store.list_versions(a["id"])) == 2


def test_findings_the_judge_could_not_check_are_not_sent_to_the_ai(client, be, llm):
    a = create(client)
    llm.answers = [outline()]
    be.outline_reports = [{"ruleSetVersion": "v1", "passed": False, "findings": [
        {"ruleId": "OL-05", "level": "B", "message": "CHECK_ERROR: x"}]}]
    generate(client, a["id"])
    llm.answers = []
    got = fix_outline(client, a["id"])
    # Lỗi judge không kiểm được thì AI không sửa nổi: không gọi, báo lỗi.
    assert got[-1][0] == "error"
    assert [t for t, _, _ in llm.asked] == ["outline"]


def test_ai_failure_is_an_error_event_and_frees_the_article(client, llm, store):
    a = create(client)
    llm.answers = [LlmError("hết lượt")]
    assert generate(client, a["id"])[-1] == ("error", {"message": "hết lượt"})
    assert store.try_lock(a["id"])


def test_a_second_job_on_the_same_article_gets_409(client, store, monkeypatch):
    monkeypatch.setattr(sse, "SAVE_WAIT", 0)
    a = create(client)
    store.try_lock(a["id"])
    response = client.post(f"/writing/articles/{a['id']}/outline/generate", headers=HEADERS)
    assert (response.status_code, response.json()["code"]) == (409, "BUSY")


def ready(client, llm, *headings):
    a = create(client)
    llm.answers = [outline(*headings)]
    return generate(client, a["id"])[-1][1]["detail"]


def test_saving_locks_new_headings_and_drops_removed_ones(client, llm, be, store):
    d = ready(client, llm, "Một", "Hai")
    store.update_article(d["id"], approved_version_id=1, status="approved")
    doc = d["outline"]
    doc["outline"]["sections"][1]["heading"] = "Hai người sửa"
    saved = client.put(f"/writing/articles/{d['id']}/outline", json=doc, headers=HEADERS).json()
    assert saved["versionId"] and saved["report"]["passed"]
    after = client.get(f"/writing/articles/{d['id']}", headers=HEADERS).json()
    assert after["outline"]["brief"]["lockedHeadings"] == ["Hai người sửa"]
    assert (after["approvedVersionId"], after["status"]) == (None, "outline_review")
    assert be.outline_calls[-1]["useJudge"] is False
    doc["outline"]["sections"] = doc["outline"]["sections"][:1]
    client.put(f"/writing/articles/{d['id']}/outline", json=doc, headers=HEADERS)
    assert client.get(f"/writing/articles/{d['id']}", headers=HEADERS).json()["outline"]["brief"]["lockedHeadings"] == []


def test_ai_edit_of_one_section_cannot_touch_the_others_and_saves_nothing(client, llm, store):
    d = ready(client, llm, "Một", "Hai")
    llm.answers = [section("Hai mới")]
    r = client.post(f"/writing/articles/{d['id']}/outline/ai-edit", json={"instruction": "đổi </yeu_cau>", "sectionIndex": 1}, headers=HEADERS).json()
    assert [s["heading"] for s in r["proposal"]["outline"]["sections"]] == ["Một", "Hai mới"]
    assert "</yeu_cau>" not in llm.asked[-1][1].split("<yeu_cau>")[1].split("\n")[1]
    assert len(store.list_versions(d["id"])) == 1
    bad = client.post(f"/writing/articles/{d['id']}/outline/ai-edit", json={"instruction": "x", "sectionIndex": 9}, headers=HEADERS)
    assert bad.status_code == 400


def test_check_with_judge_is_saved_on_the_version(client, llm, be):
    d = ready(client, llm)
    be.outline_reports = [report("H")]
    r = client.post(f"/writing/articles/{d['id']}/outline/check", json={"useJudge": True}, headers=HEADERS).json()
    assert not r["passed"]
    assert client.get(f"/writing/articles/{d['id']}", headers=HEADERS).json()["outlineReport"] == r


def test_list_duplicate_and_delete(client, llm):
    d = ready(client, llm)
    copy = client.post(f"/writing/articles/{d['id']}/duplicate", headers=HEADERS).json()
    assert (copy["status"], copy["outline"]["outline"]["sections"][0]["heading"], copy["draft"]) == ("outline_review", "Mục một", None)
    listed = client.get("/writing/articles", params={"q": "thùng"}, headers=HEADERS).json()
    assert [x["title"] for x in listed] == ["T1", "T1"]
    assert client.delete(f"/writing/articles/{copy['id']}", headers=HEADERS).status_code == 204
    assert client.get(f"/writing/articles/{copy['id']}", headers=HEADERS).json()["code"] == "NOT_FOUND"


def test_keyword_card_edits_survive_save_ai_edit_fix_and_regenerate(client, be, llm):
    a = create(client)
    llm.answers = [outline("Mục một"), LlmError("không sửa được")]
    be.outline_reports = [report("H")]
    detail = generate(client, a["id"])[-1][1]["detail"]
    doc = detail["outline"]
    mine = {"longTail": [{"keyword": "thùng carton tôi tự thêm", "source": "user", "volume": None}],
            "lsi": [], "semantic": []}
    doc["brief"]["keywordSet"] = mine

    client.put(f"/writing/articles/{a['id']}/outline", json=doc, headers=HEADERS)
    assert client.get(f"/writing/articles/{a['id']}", headers=HEADERS).json()["outline"]["brief"]["keywordSet"] == mine

    llm.answers = [outline("Mục một")]
    proposal = client.post(f"/writing/articles/{a['id']}/outline/ai-edit",
                           json={"instruction": "gọn hơn", "sectionIndex": None}, headers=HEADERS).json()["proposal"]
    assert proposal["brief"]["keywordSet"] == mine

    llm.answers = [outline("Mục một")]
    assert generate(client, a["id"])[-1][1]["detail"]["outline"]["brief"]["keywordSet"] == mine
    assert "thùng carton tôi tự thêm" in sent(llm.asked[-1])


def test_a_section_level_given_as_an_h_tag_is_read_as_a_number():
    from writer.models import OutlineSection

    section = OutlineSection(heading="Màng PE là gì", level="H2", angle="a", secondary=[], target_words=100, format="doan")
    assert section.level == 2
    assert OutlineSection(heading="x", level="h3", angle="a", secondary=[], target_words=100, format="doan").level == 3


def test_a_section_without_a_level_defaults_to_h2():
    from writer.models import OutlineSection

    assert OutlineSection(heading="x", angle="a", secondary=[], target_words=100, format="doan").level == 2


def test_user_can_add_a_page_of_our_site_but_not_of_another(client, llm, be):
    d = ready(client, llm, "Một")
    doc = d["outline"]
    path = f"/writing/articles/{d['id']}/outline"
    link = {"targetId": "manual:1", "title": "Thùng carton", "url": "https://hupuna.com/thung/", "kind": "page"}
    doc["outline"]["sections"][0]["linkTargets"] = [link]
    assert client.put(path, json=doc, headers=HEADERS).status_code == 200
    doc["outline"]["sections"][0]["linkTargets"] = [link | {"targetId": "manual:2", "url": "https://other.vn/a"}]
    assert client.put(path, json=doc, headers=HEADERS).json()["code"] == "UNKNOWN_LINK_TARGET"


def test_user_can_plan_an_allowed_external_link_with_a_reading_purpose(client, llm, settings):
    from writer.draft_service import section_packet

    detail = ready(client, llm, "Một")
    doc = detail["outline"]
    path = f"/writing/articles/{detail['id']}/outline"
    link = {
        "targetId": "manual:https://example.org/huong-dan", "title": "Hướng dẫn đóng gói",
        "url": "https://example.org/huong-dan", "kind": "external", "purpose": "Đọc cách kiểm tra kích thước thùng",
    }
    doc["outline"]["sections"][0]["linkTargets"] = [link]
    assert client.put(path, json=doc, headers=HEADERS).status_code == 422
    settings.external_links = '[{"title":"Hướng dẫn đóng gói","url":"https://example.org/huong-dan"}]'
    response = client.put(path, json=doc, headers=HEADERS)
    assert response.status_code == 200, response.text
    saved = client.get(f"/writing/articles/{detail['id']}", headers=HEADERS).json()["outline"]
    packet = section_packet(saved, 0)
    assert "Liên kết ngoài — Hướng dẫn đóng gói" not in packet
    assert link["purpose"] not in packet


def test_asking_the_ai_for_links_gives_the_section_matching_pages(client, llm, be):
    d = ready(client, llm, "Một", "Hai")
    be.targets = [{"id": "post:9", "title": "Cách đo thùng carton", "url": "https://hupuna.com/do-thung", "kind": "post"}]
    llm.answers = [section("Cách đo thùng carton")]
    r = client.post(f"/writing/articles/{d['id']}/outline/ai-edit",
                    json={"instruction": "thêm liên kết vào đây", "sectionIndex": 1}, headers=HEADERS).json()
    first, second = r["proposal"]["outline"]["sections"]
    assert [t["url"] for t in second["linkTargets"]] == ["https://hupuna.com/do-thung"]
    assert first["linkTargets"] == []
    saved = client.put(f"/writing/articles/{d['id']}/outline", json=r["proposal"], headers=HEADERS)
    assert saved.status_code == 200, saved.text


def test_no_links_are_planned_when_the_user_turned_them_off(client, llm, be):
    be.targets = [{"id": "post:9", "title": "Cách đo thùng carton", "url": "https://hupuna.com/do-thung", "kind": "post"}]
    article = create(client, style={"addLinks": False})
    llm.answers = [outline("Cách đo thùng carton")]
    detail = generate(client, article["id"])[-1][1]["detail"]
    assert detail["outline"]["outline"]["sections"][0]["linkTargets"] == []

@pytest.mark.parametrize(("rule_id", "heading"), [
    ("OL-28", "Kích thước phổ biến"),
    ("OL-29", "Carton 3 lớp và 5 lớp khác nhau thế nào?"),
])
def test_outline_auto_fixes_once_and_keeps_both_versions(client, llm, be, store, rule_id, heading):
    a = create(client)
    be.outline_reports = [
        {"ruleSetVersion": "v1", "passed": True, "findings": [
            {"ruleId": rule_id, "level": "W", "message": "Cần sửa", "quote": heading}]},
        {"ruleSetVersion": "v1", "passed": True, "findings": []},
    ]
    llm.answers = [outline(heading), outline("Chọn cỡ theo hàng")]
    got = generate(client, a["id"])
    assert any(n == "status" and "tự sửa dàn ý" in d["message"] for n, d in got)
    assert [t for t, *_ in llm.asked].count("outline-fix") == 1
    versions = store.list_versions(a["id"])
    assert [v["note"] for v in versions][:2] == ["AI tự sửa dàn ý: 1 lỗi", "AI lập dàn ý"]
    doc = got[-1][1]["detail"]["outline"]
    assert doc["outline"]["sections"][0]["heading"] == "Chọn cỡ theo hàng"
    assert doc["autoFixed"]["count"] == 1

def test_no_auto_fix_call_when_nothing_to_fix(client, llm, be, store):
    a = create(client)
    llm.answers = [outline("Một")]
    generate(client, a["id"])
    assert [t for t, *_ in llm.asked].count("outline-fix") == 0
    assert len(store.list_versions(a["id"])) == 1

def test_a_fix_that_adds_a_blocker_keeps_the_original(client, llm, be, store):
    a = create(client)
    be.outline_reports = [
        {"ruleSetVersion": "v1", "passed": True, "findings": [{"ruleId": "OL-28", "level": "W", "message": "x", "quote": "Giá"}]},
        {"ruleSetVersion": "v1", "passed": False, "findings": [{"ruleId": "OL-01", "level": "H", "message": "y"}]},
    ]
    llm.answers = [outline("Giá"), outline("Mới")]
    got = generate(client, a["id"])
    assert got[-1][1]["detail"]["outline"]["outline"]["sections"][0]["heading"] == "Giá"

def test_recent_frames_of_the_same_group_are_sent(client, llm, be, store):
    first = create(client); llm.answers = [outline("Là gì", "So sánh")]; generate(client, first["id"])
    second = create(client); llm.answers = [outline("Khác")]; generate(client, second["id"])
    assert "Là gì → So sánh" in sent(llm.asked[-1])

def test_outline_headings_get_spelling_fixes(client, llm, be, store):
    a = create(client); llm.answers = [outline("Địa chỉ uy tin")]
    doc = generate(client, a["id"])[-1][1]["detail"]["outline"]
    assert doc["outline"]["sections"][0]["heading"] == "Địa chỉ uy tín"


def test_a_locked_heading_is_never_reworded(client, llm, be):
    d = ready(client, llm, "Một", "Hai")
    doc = d["outline"]
    heading = "Cách bảo quản thùng carton một cách hiệu quả"
    doc["outline"]["sections"][1]["heading"] = heading
    path = f"/writing/articles/{d['id']}/outline"
    assert client.put(path, json=doc, headers=HEADERS).status_code == 200
    llm.answers = [outline("Một", heading)]
    got = generate(client, d["id"])[-1][1]["detail"]["outline"]
    assert got["outline"]["sections"][1]["heading"] == heading


def _hupuna_block(llm):
    cached = llm.asked[-1][2]
    return next(item for item in cached if item.startswith("<thong_tin_hupuna>"))


def test_site_prices_go_into_the_hupuna_facts_and_specs_into_the_reference(client, be, llm):
    be.products_data = [{"id": 9, "name": "Thùng carton 3 lớp", "url": "https://hupuna.com/thung-3-lop/",
                         "price": "12000", "syncedAt": "2026-12-14T08:00:00.000Z",
                         "attributes": [], "description": "Khổ | 40x30\nBảo hành 12 tháng"}]
    article = create(client)
    llm.answers = [outline("Thùng carton 3 lớp")]
    generate(client, article["id"])
    block = _hupuna_block(llm)
    assert "Giá: 12.000đ" in block and "Thùng carton 3 lớp" in block
    assert "Khổ | 40x30" not in block and "Bảo hành" not in block  # site copy is reference, never a Hupuna commitment
    reference = next(item for item in llm.asked[-1][2] if item.startswith("<tham_khao>"))
    assert "website: Thùng carton 3 lớp" in reference and "Khổ | 40x30" in reference and "12.000" not in reference


def test_an_article_with_no_catalog_still_gets_an_outline(client, be, llm):
    be.products_error = BeError("catalog down")
    article = create(client)
    llm.answers = [outline("Thùng carton")]
    generate(client, article["id"])
    assert "Sản phẩm trên website" not in _hupuna_block(llm)


def test_outline_coerces_dict_faq_items_to_strings():
    from writer.models import Outline

    outline = Outline.model_validate({
        "titles": ["T1", "T2", "T3"],
        "meta": "Meta",
        "slug": "hop-giay-cat-cnc",
        "focusKeyword": "hộp giấy cắt cnc",
        "sections": [{"heading": "Mục 1", "level": 2, "angle": "Góc nhìn", "secondary": [], "targetWords": 200}],
        "faq": [
            {"question": "Đặt bao nhiêu hộp được sản xuất riêng?", "evidenceIds": ["ev_006ba65feb0c081e"]},
            "Hộp in offset mất bao lâu?",
        ],
    })
    assert outline.faq == ["Đặt bao nhiêu hộp được sản xuất riêng?", "Hộp in offset mất bao lâu?"]
    assert outline.h1 == ""


def test_outline_h1_is_distinct_from_title_seo_and_falls_back_when_empty():
    from writer.models import Outline
    from writer.parts import Part, assemble

    parsed = Outline.model_validate({
        "titles": ["Hộp giấy cắt CNC: Báo giá & quy cách đặt in | Hupuna", "T2", "T3"],
        "h1": "Cách chọn chất liệu và đặt sản xuất hộp giấy cắt CNC theo yêu cầu",
        "meta": "Meta",
        "slug": "hop-giay-cat-cnc",
        "focusKeyword": "hộp giấy cắt cnc",
        "sections": [{"heading": "Mục 1", "level": 2, "angle": "Góc nhìn", "secondary": [], "targetWords": 200}],
        "faq": [],
    })
    doc = {"outline": parsed.model_dump(by_alias=True), "chosenTitle": 0}
    assembled = assemble(doc, [Part(-1, "Sapo", True), Part(0, "Nội dung", True)], [])
    assert assembled["draft"]["title"] == "Hộp giấy cắt CNC: Báo giá & quy cách đặt in | Hupuna"
    assert assembled["draft"]["h1"] == "Cách chọn chất liệu và đặt sản xuất hộp giấy cắt CNC theo yêu cầu"

    legacy_doc = {"outline": {**doc["outline"], "h1": ""}, "chosenTitle": 0}
    legacy = assemble(legacy_doc, [Part(-1, "Sapo", True), Part(0, "Nội dung", True)], [])
    assert legacy["draft"]["h1"] == legacy["draft"]["title"]


def test_an_answer_without_the_focus_keyword_gets_the_article_one(client, llm):
    answer = outline("Một", "Hai")
    answer.pop("focusKeyword")
    llm.answers = [answer]
    detail = generate(client, create(client)["id"])[-1][1]["detail"]
    assert detail["outline"]["outline"]["focusKeyword"] == "thùng carton"


def test_an_outline_without_h3_is_split_once(client, llm):
    flat = outline("Một", "Hai", "Ba", "Bốn")
    split = outline("Một", "Hai", "Ba", "Bốn")
    split["sections"][2:2] = [section("Hai nhỏ", level=3), section("Hai lớn", level=3)]
    for answer in (flat, split):
        for item in answer["sections"]:
            item["targetWords"] = 1200 // len(answer["sections"])
    llm.answers = [flat, split]
    detail = generate(client, create(client)["id"])[-1][1]["detail"]
    assert [t for t, _, _ in llm.asked] == ["outline", "outline-fix"]
    assert "Chưa có H2 nào được chia thành các H3" in llm.asked[1][1]
    assert [s["level"] for s in detail["outline"]["outline"]["sections"]] == [2, 2, 3, 3, 2, 2]


def test_an_outline_cut_after_its_first_section_is_planned_again(client, llm):
    cut = outline("Một")
    cut["sections"][0]["targetWords"] = 120
    llm.answers = [cut, outline("Một", "Hai")]
    detail = generate(client, create(client)["id"])[-1][1]["detail"]
    assert "dừng giữa chừng" in llm.asked[1][1]
    assert len(detail["outline"]["outline"]["sections"]) == 2


def test_a_job_waits_for_a_save_to_end(client, llm, store):
    a = create(client)
    store.try_lock(a["id"])
    threading.Timer(0.3, store.unlock, [a["id"]]).start()
    llm.answers = [outline()]
    assert generate(client, a["id"])[-1][0] == "done"


def test_asking_the_assistant_does_not_need_the_article(client, llm, store):
    a = create(client)
    llm.answers = [outline()]
    generate(client, a["id"])
    store.try_lock(a["id"])
    llm.answers = [LlmError("đã trả lời")]
    response = client.post(f"/writing/articles/{a['id']}/outline/chat", json={"message": "góp ý", "history": []}, headers=HEADERS)
    assert (response.status_code, response.json()["code"]) == (502, "AI_ERROR")


def test_a_title_only_keeps_a_count_the_outline_delivers():
    from writer.models import Outline
    from writer.outline_service import drop_false_counts
    plan = Outline.model_validate(outline("Chất liệu", "Kích thước", "Kiểu nắp", "Kết luận") | {
        "titles": ["7 Tiêu Chí Chọn Hộp Đựng Giày", "3 tiêu chí chọn hộp 5 lớp", "Hộp giày: top 9 kích thước chuẩn"], "h1": "5 bước chọn hộp"})
    drop_false_counts(plan, "hộp đựng giày")
    assert list(plan.titles) == ["Các Tiêu Chí Chọn Hộp Đựng Giày", "3 tiêu chí chọn hộp 5 lớp", "Hộp giày: các kích thước chuẩn"]
    assert plan.h1 == "Các bước chọn hộp"
    plan.titles = ("7 Tiêu chuẩn quan trọng khi chọn hộp", "5 lớp hay 3 lớp: chọn thùng nào?", "Tổng hợp 7 kích thước hộp")
    drop_false_counts(plan, "hộp đựng giày")
    assert list(plan.titles) == ["Các tiêu chuẩn quan trọng khi chọn hộp", "5 lớp hay 3 lớp: chọn thùng nào?", "Tổng hợp các kích thước hộp"]

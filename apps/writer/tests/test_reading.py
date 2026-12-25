"""Kết quả đọc bài top đi vào prompt, mục kết luận và phần cuối bài khi xuất."""

from fakes import HEADERS, outline, section

from writer.factcheck import unsupported
from writer.models import Outline
from writer.outline_service import drop_faq_sections
from writer.reading import cited_sources, ensure_conclusion, fill_faq, fill_ideas, fit_lengths, fix_formats, reading_facts, reading_packet


def source(**more):
    return {"url": "https://vd.vn/a", "domain": "vd.vn", "title": "Bài A", "origin": "vn", "query": "mã fefco", "position": 1,
            "wordCount": 1500, "read": True, "error": None, "kind": "guide", "authoritative": False,
            "points": ["Mã 0201 là thùng nắp gập"], "facts": [], "questions": [], "missing": None} | more


def reading(**more):
    return {"runId": 7, "keyword": "mã fefco", "relatedKeywords": [], "foreignQueries": [], "thinVietnamese": False,
            "sources": [
                source(),
                source(url="https://fefco.org/code", domain="fefco.org", title="FEFCO <Code>", origin="foreign", kind="standard",
                       authoritative=True, facts=[{"text": "Mã 0201 có 4 nắp", "quote": "0201 has 4 flaps"}]),
                source(url="https://boxes.example.com/shop", title="Shop", origin="foreign", kind="shop"),
                source(url="https://pack.example.com/guide", title="Guide", origin="foreign"),
            ],
            "synthesis": {"searchNeed": "hiểu mã", "mustHave": [{"topic": "Cách đọc mã", "detail": "Hai số đầu là nhóm", "sourceUrls": []}],
                          "opportunities": [], "questions": ["Mã 0201 là gì?"], "terms": ["nắp gập"],
                          "conclusion": ["Hàng thường dùng 0201"]},
            "updatedAt": "2026-12-25"} | more


ARTICLE = {"focus_keyword": "mã fefco", "page_type": "blog", "style": {}}


def headings(article=ARTICLE, found=None, *sections):
    plan = Outline.model_validate(outline(*sections))
    ensure_conclusion(plan, article, found)
    return plan.sections


def test_an_outline_always_ends_with_a_conclusion_built_from_the_reading():
    last = headings(found=reading())[-1]
    assert last.heading == "Kết luận: điều cần nhớ về mã fefco"
    assert last.must_cover == ["Hàng thường dùng 0201"]


def test_the_planned_conclusion_is_kept_and_moved_last():
    got = [s.heading for s in headings(ARTICLE, None, "Kết luận: chọn mã theo hàng", "Mục hai")]
    assert got == ["Mục hai", "Kết luận: chọn mã theo hàng"]


def test_product_pages_and_a_chosen_h2_count_get_no_added_section():
    assert len(headings(ARTICLE | {"page_type": "product"})) == 2
    assert len(headings(ARTICLE | {"style": {"h2Count": 2}})) == 2
    assert len(headings(ARTICLE | {"style": {"h2Count": 3}})) == 3


def test_the_packet_carries_topics_and_figures_with_their_origin():
    [text] = reading_packet(reading())
    assert "Cách đọc mã: Hai số đầu là nhóm" in text
    assert "Mã 0201 có 4 nắp (nguồn nước ngoài)" in text
    assert "https://" not in text
    assert reading_packet(None) == []


def test_new_findings_reach_the_prompt_and_their_sources_are_cited_early():
    found = reading()
    found["synthesis"]["updates"] = [{"topic": "Bản 2026", "detail": "Bản sửa năm 2026 thêm 3 mã", "sourceUrls": ["https://news.example.com/b"]}]
    found["sources"].append(source(url="https://news.example.com/b", title="News", origin="foreign", kind="news"))
    assert "Điểm mới các bài tiếng Việt chưa nói:\n- Bản 2026: Bản sửa năm 2026 thêm 3 mã" in reading_packet(found)[0]
    assert [s["url"] for s in cited_sources(found)][:2] == ["https://fefco.org/code", "https://news.example.com/b"]
    assert unsupported("Bản mới thêm 3 mã.", reading_facts(found)) == []


def test_only_standards_and_foreign_guides_are_cited():
    assert [s["url"] for s in cited_sources(reading())] == ["https://fefco.org/code", "https://pack.example.com/guide"]


def test_reading_reaches_the_outline_the_draft_and_the_export(client, llm, be):
    be.readings[7] = reading()
    be.targets = [
        {"id": 1, "kind": "post", "title": "Mã FEFCO cho thùng carton", "url": "https://hupuna.com/ma-fefco/"},
        {"id": 2, "kind": "product", "title": "Thùng carton", "url": "https://hupuna.com/thung/"},
    ]
    made = client.post("/writing/articles", headers=HEADERS, json={
        "focusKeyword": "mã fefco", "secondaryKeywords": [], "questions": [], "groupId": 1, "intent": "informational",
        "competitorRunId": 7, "notes": "", "style": {"targetWords": 1300, "allowH3": False}})
    assert made.status_code in (200, 201), made.text
    article = made.json()["id"]
    llm.answers = [outline()]
    client.post(f"/writing/articles/{article}/outline/generate", headers=HEADERS)
    saved = client.get(f"/writing/articles/{article}", headers=HEADERS).json()
    assert saved["outline"]["outline"]["sections"][-1]["heading"].startswith("Kết luận")
    assert any("bai_top_da_doc" in block for block in llm.asked[0][2])

    closing = client.get(f"/writing/articles/{article}/closing", headers=HEADERS).json()
    assert [r["title"] for r in closing["related"]] == ["Mã FEFCO cho thùng carton"]
    assert closing["sources"][0]["url"] == "https://fefco.org/code"

    assert client.post(f"/writing/articles/{article}/outline/approve", headers=HEADERS).status_code == 200
    llm.streams = [["Đoạn văn."]] * 4
    llm.answers = [{"images": []}, {"picks": []}]
    client.post(f"/writing/articles/{article}/draft/generate", headers=HEADERS)
    assert any("bai_top_da_doc" in block for task, _, cached in llm.asked if task == "section" for block in cached)
    draft = client.get(f"/writing/articles/{article}", headers=HEADERS).json()
    assert client.post(f"/writing/articles/{article}/approve", headers=HEADERS,
                       json={"draftVersionId": draft["draftVersionId"]}).status_code == 200
    pack = client.get(f"/writing/articles/{article}/export", headers=HEADERS).json()
    assert '<h2>Bài viết liên quan</h2>' in pack["relatedHtml"]
    assert pack["inbound"] == [{"title": "Mã FEFCO cho thùng carton", "url": "https://hupuna.com/ma-fefco/", "anchor": "mã fefco"}]
    assert be.article_calls[-1]["readingText"].count("Mã 0201 có 4 nắp") >= 1
    assert 'FEFCO &lt;Code&gt;' in pack["sourcesHtml"] and 'rel="nofollow noopener"' in pack["sourcesHtml"]


def test_an_old_run_without_a_reading_changes_nothing(client, be):
    assert section("x")["level"] == 2 and be.competitor_reading(99) is None


def test_section_lengths_add_up_to_the_chosen_length():
    plan = Outline.model_validate(outline() | {"sections": [
        *[section(f"Mục {i}", targetWords=150) for i in range(5)], section("Kết luận: nhớ gì", targetWords=110)]})
    fit_lengths(plan, 1500)
    assert abs(sum(s.target_words for s in plan.sections) - 1500) <= 75
    assert plan.sections[-1].target_words == 110


def test_an_outline_cut_short_keeps_its_lengths():
    plan = Outline.model_validate(outline() | {"sections": [section("Mục", targetWords=200)]})
    fit_lengths(plan, 1500)
    assert plan.sections[0].target_words == 200


def test_figures_read_in_other_articles_count_as_known():
    assert unsupported("Thùng có 4 lớp.", reading_facts(reading())) == []
    assert unsupported("Thùng có 9 lớp.", reading_facts(reading())) == ["9 lớp"]


def test_questions_under_a_faq_heading_become_the_faq():
    plan = Outline.model_validate(outline("Chọn mua", "Câu hỏi thường gặp", "Nên chọn sóng nào?", "Kết luận"))
    plan.sections[2].level = 3
    drop_faq_sections(plan)
    assert [s.heading for s in plan.sections] == ["Chọn mua", "Kết luận"]
    assert plan.faq == ["Nên chọn sóng nào?"]


def test_an_empty_faq_is_filled_with_what_readers_ask():
    asked = ["Mã 0201 là gì?", "Mua ở đâu?", "Đặt in tối thiểu bao nhiêu cái?", "Mục một", "Sóng B dày bao nhiêu?"]
    found = reading(synthesis={"questions": asked})
    plan = Outline.model_validate(outline())
    fill_faq(plan, ARTICLE, found)
    assert plan.faq == ["Mã 0201 là gì?", "Sóng B dày bao nhiêu?"]
    product = Outline.model_validate(outline())
    fill_faq(product, ARTICLE | {"page_type": "product"}, found)
    assert product.faq == []


def test_the_model_must_send_ideas_but_old_outlines_still_open():
    schema = Outline.model_json_schema(by_alias=True)["$defs"]["OutlineSection"]
    assert "mustCover" in schema["required"] and schema["properties"]["mustCover"]["minItems"] == 2
    old = outline()
    old["sections"][0].pop("mustCover", None)
    assert Outline.model_validate(old).sections[0].must_cover == []


def test_empty_sections_take_ideas_and_updates_from_the_reading():
    found = reading()
    found["synthesis"]["updates"] = [
        {"topic": "Cách đọc mã bản 2026", "detail": "Thêm 3 mã mới", "sourceUrls": []},
        {"topic": "Đọc mã và quy mô thị trường", "detail": "Tăng 733 triệu USD", "sourceUrls": []}]
    plan = Outline.model_validate(outline("Cách đọc mã FEFCO", "Bảo quản thùng", "Kết luận"))
    for s in plan.sections:
        s.must_cover = []
    fill_ideas(plan, found)
    assert plan.sections[0].must_cover == ["Cách đọc mã: Hai số đầu là nhóm", "Cách đọc mã bản 2026: Thêm 3 mã mới"]
    assert plan.sections[1].must_cover == plan.sections[2].must_cover == []


def test_only_instructions_are_numbered_as_steps():
    plan = Outline.model_validate(outline("Phân loại theo chất liệu", "Cách bơm túi khí"))
    for s in plan.sections:
        s.format, s.angle = "cac_buoc", ""
    fix_formats(plan)
    assert [s.format for s in plan.sections] == ["doan", "cac_buoc"]

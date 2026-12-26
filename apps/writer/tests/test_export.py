import json

from fakes import HEADERS, report
from test_edit import post, read, written
from writer.export_service import to_html


def approve(client, article, version=None):
    return post(client, article, "approve", {"draftVersionId": version or read(client, article)["draftVersionId"]})


def test_only_the_latest_version_can_be_approved(client, llm, store, be):
    article = written(client, llm, store, be, final=report())
    got = approve(client, article, 999)
    assert (got.status_code, got.json()["code"]) == (409, "NOT_LATEST")


def test_a_blocking_finding_refuses_approval_until_passed(client, llm, store, be):
    article = written(client, llm, store, be, final=report("H", quote="Mục hai."))
    be.article_reports = [report("H", quote="Mục hai.")]
    got = approve(client, article)
    assert (got.status_code, got.json()["code"]) == (409, "BLOCKED")
    post(client, article, "skips", {"ruleId": "R-0", "quote": "Mục hai.", "reason": "chấp nhận được"})
    be.article_reports = [report("H", quote="Mục hai.")]
    assert approve(client, article).json()["status"] == "approved"


def test_approve_does_not_call_judge(client, llm, store, be):
    article = written(client, llm, store, be)
    approve(client, article)
    asked = be.article_calls[-1]
    assert (asked["useJudge"], asked["forceJudge"]) == (False, False)


def test_an_unfinished_part_refuses_approval(client, llm, store, be):
    from writer.llm import LlmIncomplete

    article = written(client, llm, store, be, parts=[["Mở."], ["Một."], ["nửa", LlmIncomplete("x")]], final=report())
    assert approve(client, article).json()["code"] == "INCOMPLETE"


def test_export_needs_an_approval_of_the_current_version(client, llm, store, be):
    article = written(client, llm, store, be, final=report())
    get = lambda: client.get(f"/writing/articles/{article}/export", headers=HEADERS)
    assert get().json()["code"] == "NOT_APPROVED"
    seen = client.get(f"/writing/articles/{article}/export?preview=true", headers=HEADERS).json()
    assert "<h2>Một</h2>" in seen["html"] and read(client, article)["status"] == "draft"
    approve(client, article)
    package = get().json()
    assert package["title"] == "T1" and "<h2>Một</h2>" in package["html"]
    assert "<h1" not in package["html"] and "⟦" not in package["html"]
    client.put(f"/writing/articles/{article}/draft", json=read(client, article)["draft"], headers=HEADERS)
    assert get().json()["code"] == "NOT_APPROVED"


def test_removing_a_skip_withdraws_the_approval(client, llm, store, be):
    article = written(client, llm, store, be, final=report("H", quote="Mục hai."))
    post(client, article, "skips", {"ruleId": "R-0", "quote": "Mục hai.", "reason": "chấp nhận được"})
    be.article_reports = [report("H", quote="Mục hai.")]
    assert approve(client, article).json()["status"] == "approved"
    client.delete(f"/writing/articles/{article}/skips", params={"ruleId": "R-0", "quote": "Mục hai."}, headers=HEADERS)
    assert read(client, article)["status"] == "draft"


def test_export_rechecks_allowed_external_destinations(client, llm, store, be, settings):
    article = written(client, llm, store, be, final=report())
    detail = read(client, article)
    draft = detail["draft"]
    url = "https://example.org/reference"
    draft["links"] = [{"sectionIndex": 0, "anchor": "Hộp dày 3 lớp", "url": url, "kind": "external"}]
    version = store.add_version(article, "draft", draft, report(), "user", "Link đã chọn", "u@x")
    store.update_article(article, draft_version_id=version, approved_version_id=version, status="approved")
    settings.external_links = json.dumps([{"title": "Nguồn tham khảo", "url": url}])
    first = client.get(f"/writing/articles/{article}/export", headers=HEADERS)
    assert first.status_code == 200 and url in first.json()["html"]
    settings.external_links = "[]"
    stale = client.get(f"/writing/articles/{article}/export", headers=HEADERS)
    assert (stale.status_code, stale.json()["code"]) == (409, "LINK_TARGET_STALE")


def test_export_has_faq_schema():
    from writer.export_service import faq_schema

    script = faq_schema([{"question": "Có bền?", "answer": "Bền </script>."}, {"question": "Trống?", "answer": " "}])
    assert script.startswith('<script type="application/ld+json">') and script.count("</script>") == 1
    data = json.loads(script.split(">", 1)[1].rsplit("<", 1)[0])
    marked = json.loads(faq_schema([{"question": "Dày?", "answer": "**3 lớp** hoặc:\n\n- 5 lớp"}]).split(">", 1)[1].rsplit("<", 1)[0])
    assert marked["mainEntity"][0]["acceptedAnswer"]["text"] == "3 lớp hoặc: 5 lớp"
    assert data["@type"] == "FAQPage" and [q["name"] for q in data["mainEntity"]] == ["Có bền?"]
    assert faq_schema([]) == ""


def test_html_keeps_only_plain_tags():
    draft = {
        "intro": "<script>alert(1)</script>\n\nBạn xem **đậm**.",
        "sections": [
            {"heading": "A <b>", "level": 2, "text": "| Cỡ | Dày |\n|---|---|\n| 20 | 3 |"},
            {"heading": "B", "level": 3, "text": "<p class=x style=y>đoạn</p>"},
        ],
    }
    html, faq = to_html(draft, [{"question": "Giá?", "answer": "Xem [đây](http://x)."}])
    assert "script" not in html and "alert" not in html and "class" not in html and "style" not in html
    assert "<strong>đậm</strong>" in html and "<table>" in html
    assert "<h2>A &lt;b&gt;</h2>" in html and "<h3>B</h3>" in html
    assert faq.startswith("<h2>Câu hỏi thường gặp</h2>\n<h3>Giá?</h3>") and "href" not in faq


def test_image_ideas_are_saved_on_the_article(client, llm, store, be):
    article = written(client, llm, store, be)
    llm.answers = [{"images": [{"shot": f"ảnh {i}", "alt": f"alt {i}"} for i in range(3)]}]
    got = post(client, article, "images").json()
    assert [x["alt"] for x in got["images"]] == ["alt 0", "alt 1", "alt 2"]
    assert llm.asked[-1][0] == "images"


def test_one_image_is_edited_without_sending_the_whole_list(client, llm, store, be):
    article = written(client, llm, store, be)
    llm.answers = [{"images": [{"shot": f"ảnh {i}", "alt": f"alt {i}"} for i in range(3)]}]
    post(client, article, "images")
    url = f"/writing/articles/{article}/images/1"
    got = client.patch(url, json={"alt": "mới", "caption": "chú thích"}, headers=HEADERS).json()["images"]
    assert [x["alt"] for x in got] == ["alt 0", "mới", "alt 2"] and got[1]["caption"] == "chú thích"
    got = client.patch(url, json={"caption": None, "sectionIndex": 0, "placement": "top"}, headers=HEADERS).json()["images"]
    assert "caption" not in got[1] and got[1]["sectionIndex"] == 0 and got[1]["alt"] == "mới"
    assert client.patch(url, json={"alt": " "}, headers=HEADERS).status_code == 400


def test_image_can_be_unselected_and_restored_without_regeneration(client, llm, store, be):
    article = written(client, llm, store, be, final=report())
    llm.answers = [{"images": [{"shot": f"ảnh {i}", "alt": f"alt {i}"} for i in range(3)]}]
    post(client, article, "images")
    images = read(client, article)["images"]
    images[0]["generatedImageId"] = "existing-image-id"
    store.update_article(article, images=images)
    original = read(client, article)["images"][0]
    approve(client, article)
    url = f"/writing/articles/{article}/images/0/selection"
    export_url = f"/writing/articles/{article}/export"

    hidden = client.patch(url, json={"selected": False}, headers=HEADERS)
    assert hidden.status_code == 200
    assert hidden.json()["images"][0]["selected"] is False
    assert len(client.get(export_url, headers=HEADERS).json()["images"]) == 2

    restored = client.patch(url, json={"selected": True}, headers=HEADERS)
    assert restored.status_code == 200
    assert restored.json()["images"][0]["generatedImageId"] == original["generatedImageId"]
    assert restored.json()["images"][0]["selected"] is True
    assert len(client.get(export_url, headers=HEADERS).json()["images"]) == 3


DRAFT = {
    "intro": "Mở bài về hộp carton.",
    "sections": [{"heading": "Một", "level": 2, "text": "Chọn hộp carton nắp gài hoặc hộp 5 lớp."}],
}
INTERNAL = {"sectionIndex": 0, "anchor": "hộp carton nắp gài", "url": "https://hupuna.com/sp/nap-gai/", "kind": "internal"}
EXTERNAL = {"sectionIndex": 0, "anchor": "hộp 5 lớp", "url": "https://tcvn.gov.vn/bao-bi/?a=1&b=2", "kind": "external"}


def test_export_joins_links_into_the_html_without_touching_the_text():
    body, _ = to_html(DRAFT, [], [INTERNAL, EXTERNAL])
    assert '<a href="https://hupuna.com/sp/nap-gai/">hộp carton nắp gài</a>' in body
    assert 'target="_blank"' in body and 'rel="noopener"' in body and "hộp 5 lớp</a>" in body
    assert DRAFT["sections"][0]["text"] == "Chọn hộp carton nắp gài hoặc hộp 5 lớp."


def test_internal_links_carry_no_target_and_external_ones_open_in_a_new_tab():
    body, _ = to_html(DRAFT, [], [INTERNAL, EXTERNAL])
    internal = next(a for a in body.split("<a ") if "nap-gai" in a)
    assert "target" not in internal.split(">")[0]
    external = next(a for a in body.split("<a ") if "tcvn" in a)
    assert 'href="https://tcvn.gov.vn/bao-bi/?a=1&amp;b=2" target="_blank" rel="noopener"' in "<a " + external


def test_a_link_whose_anchor_was_edited_away_is_not_exported():
    gone = {**INTERNAL, "anchor": "cụm đã bị sửa"}
    body, _ = to_html(DRAFT, [], [gone])
    assert "<a" not in body


def test_unsafe_urls_and_hand_written_markup_are_stripped():
    bad = {**INTERNAL, "url": "javascript:alert(1)"}
    body, _ = to_html(DRAFT, [], [bad])
    assert "javascript" not in body
    typed = {"intro": 'Xem <a href="https://x.vn" onclick="x()" target="_blank">đây</a>.', "sections": DRAFT["sections"]}
    out, _ = to_html(typed, [], [])
    assert "onclick" not in out and "target" not in out


def test_urls_with_brackets_and_spaces_stay_one_link():
    odd = {**INTERNAL, "url": "https://hupuna.com/a (b)/"}
    body, _ = to_html(DRAFT, [], [odd])
    assert "hộp carton nắp gài</a>" in body and "%28b%29" in body


def test_without_links_the_html_is_what_it_was():
    assert to_html(DRAFT, []) == to_html(DRAFT, [], [])
    assert "<a" not in to_html(DRAFT, [])[0]


def test_cluster_lists_one_article_per_related_keyword(client, llm, store, be):
    from writer.export_service import ExportService

    article = store.get_article(written(client, llm, store, be, final=report()))
    for keyword, status in (("thùng carton nắp gài", "draft"), ("Thùng carton nắp gài", "approved"), ("thùng carton 5 lớp", "draft"),
                            ("thùng carton 7 lớp", "outline_review"), ("túi niêm phong", "approved"), (article["focus_keyword"], "approved")):
        store.create_article({"focus_keyword": keyword, "status": status}, "u")
    found = ExportService(store, be, llm).cluster_articles(article)
    assert [(a["keyword"], a["approved"]) for a in found] == [("Thùng carton nắp gài", True), ("thùng carton 5 lớp", False)]


def test_inbound_links_use_a_different_anchor_for_each_old_page(client, llm, store, be):
    from writer.export_service import ExportService

    article = {**store.get_article(written(client, llm, store, be, final=report())), "secondary": ["hộp carton đóng hàng", "giá"]}
    be.targets = [{"id": i, "kind": "post", "title": f"Thùng carton loại {i}", "url": f"https://hupuna.com/{slug}/"}
                  for i, slug in enumerate(("mot", "hai", "bai-nay"))]
    got = ExportService(store, be, llm).inbound(article, "bai-nay")
    assert [(g["url"], g["anchor"]) for g in got] == [("https://hupuna.com/mot/", "thùng carton"), ("https://hupuna.com/hai/", "hộp carton đóng hàng")]

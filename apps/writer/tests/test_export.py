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


def test_export_has_faq_schema():
    from writer.export_service import faq_schema

    script = faq_schema([{"question": "Có bền?", "answer": "Bền </script>."}, {"question": "Trống?", "answer": " "}])
    assert script.startswith('<script type="application/ld+json">') and script.count("</script>") == 1
    data = json.loads(script.split(">", 1)[1].rsplit("<", 1)[0])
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
    assert faq.startswith("<h3>Giá?</h3>") and "href" not in faq


def test_image_ideas_are_saved_on_the_article(client, llm, store, be):
    article = written(client, llm, store, be)
    llm.answers = [{"images": [{"shot": f"ảnh {i}", "alt": f"alt {i}"} for i in range(3)]}]
    got = post(client, article, "images").json()
    assert [x["alt"] for x in got["images"]] == ["alt 0", "alt 1", "alt 2"]
    assert llm.asked[-1][0] == "images"

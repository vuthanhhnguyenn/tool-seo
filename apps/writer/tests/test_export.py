from fakes import HEADERS, report
from test_edit import post, read, written
from writer.export_service import to_html


def approve(client, article, version=None):
    return post(client, article, "approve", {"draftVersionId": version or read(client, article)["draftVersionId"]})


def judged(*levels, quote=None):
    return report(*levels, quote=quote) | {"judged": True}


def test_only_the_latest_version_can_be_approved(client, llm, store, be):
    article = written(client, llm, store, be, final=judged())
    got = approve(client, article, 999)
    assert (got.status_code, got.json()["code"]) == (409, "NOT_LATEST")


def test_a_blocking_finding_refuses_approval_until_skipped(client, llm, store, be):
    article = written(client, llm, store, be, final=judged("B", quote="Mục hai."))
    got = approve(client, article)
    assert (got.status_code, got.json()["code"]) == (409, "BLOCKED")
    post(client, article, "skips", {"ruleId": "R-0", "quote": "Mục hai.", "reason": "chấp nhận được"})
    assert approve(client, article).json()["status"] == "approved"


def test_a_version_the_judge_has_not_read_is_judged_at_approval(client, llm, store, be):
    article = written(client, llm, store, be, final=report())
    be.article_reports = [judged("B", quote="Mục hai.")]
    assert approve(client, article).json()["code"] == "BLOCKED"
    asked = be.article_calls[-1]
    assert (asked["useJudge"], asked["forceJudge"]) == (True, True)
    assert read(client, article)["draftReport"]["findings"][0]["level"] == "B"


def test_a_failed_judge_cannot_be_approved(client, llm, store, be):
    article = written(client, llm, store, be, final=report())
    failed = report("B") | {"judged": False}
    failed["findings"][0]["message"] = "CHECK_ERROR: hết lượt"
    be.article_reports = [failed]
    assert approve(client, article).json()["code"] == "JUDGE_FAILED"


def test_an_unfinished_part_refuses_approval(client, llm, store, be):
    from writer.llm import LlmIncomplete

    article = written(client, llm, store, be, parts=[["Mở."], ["Một."], ["nửa", LlmIncomplete("x")]], final=judged())
    assert approve(client, article).json()["code"] == "INCOMPLETE"


def test_export_needs_an_approval_of_the_current_version(client, llm, store, be):
    article = written(client, llm, store, be, final=judged())
    get = lambda: client.get(f"/writing/articles/{article}/export", headers=HEADERS)
    assert get().json()["code"] == "NOT_APPROVED"
    approve(client, article)
    package = get().json()
    assert package["title"] == "T1" and "<h2>Một</h2>" in package["html"]
    assert "<h1" not in package["html"] and "⟦" not in package["html"]
    client.put(f"/writing/articles/{article}/draft", json=read(client, article)["draft"], headers=HEADERS)
    assert get().json()["code"] == "NOT_APPROVED"


def test_removing_a_skip_withdraws_the_approval(client, llm, store, be):
    article = written(client, llm, store, be, final=judged("B", quote="Mục hai."))
    post(client, article, "skips", {"ruleId": "R-0", "quote": "Mục hai.", "reason": "chấp nhận được"})
    approve(client, article)
    client.delete(f"/writing/articles/{article}/skips", params={"ruleId": "R-0", "quote": "Mục hai."}, headers=HEADERS)
    assert read(client, article)["status"] == "draft"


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

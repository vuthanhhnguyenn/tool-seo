from fakes import HEADERS, events, outline, report, section

from writer.be_client import BeError
from writer.llm import LlmError


def create(client, **extra):
    body = {"focusKeyword": "thùng carton", "groupId": 36, "secondaryKeywords": [" hộp ", ""]} | extra
    response = client.post("/writing/articles", json=body, headers=HEADERS)
    assert response.status_code == 200, response.text
    return response.json()


def generate(client, article_id):
    return events(client.post(f"/writing/articles/{article_id}/outline/generate", headers=HEADERS))


def test_create_trims_lines_and_survives_a_missing_post_search(client, be):
    be.posts = BeError("404")
    a = create(client)
    assert (a["secondaryKeywords"], a["status"], a["similarTitles"]) == (["hộp"], "new", [])
    be.posts = [{"title": "Thùng carton cũ", "url": "u"}]
    assert create(client)["similarTitles"] == be.posts


def test_generate_fixes_blocking_findings_and_saves_the_better_outline(client, be, llm):
    a = create(client)
    llm.answers = [outline("Sai"), outline("Đúng một", "Đúng hai")]
    be.outline_reports = [report("B"), report("W")]
    got = generate(client, a["id"])
    assert got[-1][0] == "done"
    detail = got[-1][1]["detail"]
    assert detail["status"] == "outline_review"
    assert detail["outline"]["outline"]["sections"][0]["heading"] == "Đúng một"
    assert detail["outline"]["outline"]["focusKeyword"] == "thùng carton"
    assert [c["useJudge"] for c in be.outline_calls] == [True, True]
    assert [t for t, _, _ in llm.asked] == ["outline", "outline-fix"]


def test_a_fix_that_adds_findings_is_rejected_and_rounds_are_limited(client, be, llm):
    a = create(client)
    llm.answers = [outline("Gốc"), outline("Tệ hơn"), outline("Vẫn tệ")]
    be.outline_reports = [report("B"), report("B", "H"), report("B")]
    detail = generate(client, a["id"])[-1][1]["detail"]
    assert detail["outline"]["outline"]["sections"][0]["heading"] == "Gốc"
    assert len(llm.asked) == 3


def test_findings_the_judge_could_not_check_are_not_sent_to_the_ai(client, be, llm):
    a = create(client)
    llm.answers = [outline()]
    be.outline_reports = [{"ruleSetVersion": "v1", "passed": False, "findings": [{"ruleId": "OL-05", "level": "B", "message": "CHECK_ERROR: x"}]}]
    assert generate(client, a["id"])[-1][0] == "done"
    assert len(llm.asked) == 1


def test_ai_failure_is_an_error_event_and_frees_the_article(client, llm, store):
    a = create(client)
    llm.answers = [LlmError("hết lượt")]
    assert generate(client, a["id"])[-1] == ("error", {"message": "hết lượt"})
    assert store.try_lock(a["id"])


def test_a_second_job_on_the_same_article_gets_409(client, store):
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

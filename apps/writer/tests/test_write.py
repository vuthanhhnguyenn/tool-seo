"""One button: from a keyword to a whole draft in one background job."""
from fakes import HEADERS, events, outline, report

FORM = {"focusKeyword": "thùng carton", "groupId": 1, "intent": "informational", "ideaLinkUrls": []}
STREAMS = [["Một."], ["Hai."], ["Mở bài."]]


def create(client):
    return client.post("/writing/articles", json=FORM, headers=HEADERS).json()["id"]


def write(client, article_id, **body):
    return client.post(f"/writing/articles/{article_id}/write", json=body, headers=HEADERS)


def test_a_keyword_becomes_a_draft_in_one_call(client, llm, store):
    article_id = create(client)
    llm.answers, llm.streams = [outline()], list(STREAMS)
    got = events(write(client, article_id))
    names = [name for name, _ in got]
    assert names.count("done") == 1 and names[-1] == "done"
    planned = next(data for name, data in got if name == "outline")
    assert [s["heading"] for s in planned["sections"]] == ["Mục một", "Mục hai"] and planned["title"]
    assert names.index("outline") < names.index("section_start")
    assert got[-1][1]["detail"]["draft"]["draft"]["sections"][0]["text"] == "Một."
    assert store.try_lock(article_id)


def test_a_blocked_outline_is_repaired_once_and_then_written(client, llm, be):
    article_id = create(client)
    # The check after the outline, the one after its own repair, then the one after the extra repair.
    be.outline_reports = [report("H"), report("H"), report()]
    llm.answers, llm.streams = [outline(), outline(), outline()], list(STREAMS)
    got = events(write(client, article_id))
    assert got[-1][0] == "done", got[-1]


def test_an_outline_that_stays_blocked_is_left_to_the_user(client, llm, be, store):
    article_id = create(client)
    be.outline_reports = [report("H")] * 3
    llm.answers = [outline(), outline(), outline()]
    got = events(write(client, article_id))
    assert got[-1][0] == "error" and "Dàn ý còn lỗi" in got[-1][1]["message"]
    article = store.get_article(article_id)
    assert article["outline_version_id"] and not article["draft_version_id"]


def test_an_outline_already_there_is_kept(client, llm):
    article_id = create(client)
    llm.answers = [outline("Mục riêng")]
    client.post(f"/writing/articles/{article_id}/outline/generate", headers=HEADERS)
    llm.answers, llm.streams = [], [["Một."], ["Mở bài."]]
    got = events(write(client, article_id))
    assert got[-1][0] == "done", got[-1]
    assert [s["heading"] for s in got[-1][1]["detail"]["draft"]["draft"]["sections"]] == ["Mục riêng"]


def test_a_written_article_is_never_written_over(client, llm):
    article_id = create(client)
    llm.answers, llm.streams = [outline()], list(STREAMS)
    write(client, article_id)
    assert write(client, article_id).status_code == 409


def test_an_outline_the_user_edited_is_not_rewritten(client, llm, be, store):
    article_id = create(client)
    llm.answers = [outline()]
    client.post(f"/writing/articles/{article_id}/outline/generate", headers=HEADERS)
    doc = store.get_version(store.get_article(article_id)["outline_version_id"])["content"]
    be.outline_reports = [report("H", quote="Mục một")]
    saved = client.put(f"/writing/articles/{article_id}/outline", json=doc, headers=HEADERS)
    assert saved.status_code == 200, saved.text
    llm.answers = []
    got = events(write(client, article_id))
    assert got[-1][0] == "error" and "Dàn ý còn lỗi" in got[-1][1]["message"]
    assert store.get_version(store.get_article(article_id)["outline_version_id"])["author"] == "user"

from fakes import HEADERS, outline
from test_edit import written

NEW = {"focusKeyword": "thùng carton", "groupId": 36}


def made(client, llm):
    article = client.post("/writing/articles", json=NEW, headers=HEADERS).json()["id"]
    llm.answers = [outline()]
    client.post(f"/writing/articles/{article}/outline/generate", headers=HEADERS)
    llm.asked.clear()
    return article


def ask(client, article, field):
    return client.post(f"/writing/articles/{article}/ideas", json={"field": field}, headers=HEADERS)


def test_new_titles_are_offered_without_saving_anything(client, llm, store, be):
    article = made(client, llm)
    versions = len(store.list_versions(article))
    llm.answers = [{"options": ["thùng carton A", "thùng carton B", "thùng carton C"]}]
    got = ask(client, article, "title")
    assert [o["text"] for o in got.json()["options"]] == ["thùng carton A", "thùng carton B", "thùng carton C"]
    task, question, _ = llm.asked[0]
    assert task == "title-ideas" and "T1" in question and "Mục một" in question
    assert len(store.list_versions(article)) == versions


def test_meta_ideas_use_their_own_task(client, llm, store, be):
    article = made(client, llm)
    llm.answers = [{"options": ["a", "b", "c"]}]
    ask(client, article, "meta")
    assert llm.asked[0][0] == "meta-ideas"


def test_ideas_need_an_outline_and_a_known_field(client, llm, store, be):
    article = client.post("/writing/articles", json=NEW, headers=HEADERS).json()["id"]
    assert ask(client, article, "title").json()["code"] == "NO_OUTLINE"
    assert ask(client, article, "slug").status_code == 422


def test_sapo_ideas_keep_their_sources_and_hide_the_markers(client, llm, store, be):
    article = written(client, llm, store, be)
    answer = "Hộp dày 3 lớp ⟦SP-1⟧. Giao nhanh ⟦SP-9⟧."
    llm.answers = [{"options": [answer, "Hai.", "Ba."]}]
    first = ask(client, article, "sapo").json()["options"][0]
    assert first["text"] == "Hộp dày 3 lớp. Giao nhanh."
    assert first["claims"] == [{"sentence": "Hộp dày 3 lớp.", "sourceId": "SP-1"}]
    task, question, _ = llm.asked[0]
    assert task == "sapo-ideas" and "Mở bài." in question


def test_sapo_ideas_need_a_written_article(client, llm, store, be):
    article = made(client, llm)
    assert ask(client, article, "sapo").json()["code"] == "NO_DRAFT"

"""Route bài viết: tạo bài mang facts và competitorRunId, sửa sau khi tạo."""

from fakes import HEADERS


def test_facts_saved_and_returned(client):
    made = client.post(
        "/writing/articles",
        json={
            "focusKeyword": "thùng carton", "groupId": 36,
            "facts": "Hupuna giao hàng trong 2 ngày", "competitorRunId": 7,
        },
        headers=HEADERS,
    ).json()
    assert made["facts"] == "Hupuna giao hàng trong 2 ngày"
    assert made["competitorRunId"] == 7

    changed = client.put(
        f"/writing/articles/{made['id']}/facts",
        json={"facts": "Đổi trả trong 7 ngày", "competitorRunId": None},
        headers=HEADERS,
    ).json()
    assert (changed["facts"], changed["competitorRunId"]) == ("Đổi trả trong 7 ngày", None)

    assert client.put("/writing/articles/999/facts", json={"facts": "x"}, headers=HEADERS).status_code == 404
    assert client.put(f"/writing/articles/{made['id']}/facts", json={"facts": "x" * 2001},
                      headers=HEADERS).status_code == 422


def test_duplicate_keeps_facts_and_competitor_run(client):
    made = client.post(
        "/writing/articles",
        json={"focusKeyword": "thùng carton", "groupId": 36, "facts": "Giao trong 2 ngày", "competitorRunId": 7},
        headers=HEADERS,
    ).json()
    copy = client.post(f"/writing/articles/{made['id']}/duplicate", headers=HEADERS).json()
    assert (copy["facts"], copy["competitorRunId"]) == ("Giao trong 2 ngày", 7)


def _create(client, **extra):
    return client.post("/writing/articles", json={"focusKeyword": "thùng carton", "groupId": 36, **extra}, headers=HEADERS)


def test_list_returns_the_stored_article_type(client):
    made = _create(client, pageType="product")
    assert made.status_code < 300
    listed = client.get("/writing/articles", headers=HEADERS)
    assert listed.status_code == 200
    assert next(row for row in listed.json() if row["id"] == made.json()["id"])["pageType"] == "product"


def test_several_intents_are_saved_in_order(client):
    made = _create(client, intents=["commercial", "transactional"], intentLayout="mixed").json()
    assert made["intents"] == ["commercial", "transactional"]
    assert (made["intent"], made["intentLayout"]) == ("commercial", "mixed")
    again = client.get(f"/writing/articles/{made['id']}", headers=HEADERS).json()
    assert (again["intents"], again["intentLayout"]) == (["commercial", "transactional"], "mixed")


def test_old_body_with_only_intent_still_works(client):
    made = _create(client, intent="informational").json()
    assert (made["intents"], made["intent"], made["intentLayout"]) == (["informational"], "informational", "blocks")


def test_research_mode_round_trips_independently_of_page_type(client):
    made = _create(client, pageType="product", researchMode=True).json()
    assert (made["pageType"], made["researchMode"]) == ("product", True)
    copy = client.post(f"/writing/articles/{made['id']}/duplicate", headers=HEADERS).json()
    assert (copy["pageType"], copy["researchMode"]) == ("product", True)


def test_the_main_intent_is_the_first_of_the_list(client):
    made = _create(client, intent="informational", intents=["transactional", "informational"]).json()
    assert (made["intent"], made["intents"]) == ("transactional", ["transactional", "informational"])


def test_bad_intent_lists_are_refused(client):
    for bad in (["commercial", "commercial"], [], ["informational", "commercial", "transactional", "navigational"]):
        response = _create(client, intents=bad)
        assert response.status_code == 422, bad
    assert client.get("/writing/articles", headers=HEADERS).json() == []


def test_duplicate_keeps_the_intents_and_layout(client):
    made = _create(client, intents=["commercial", "transactional"], intentLayout="mixed").json()
    copy = client.post(f"/writing/articles/{made['id']}/duplicate", headers=HEADERS).json()
    assert (copy["intents"], copy["intentLayout"]) == (["commercial", "transactional"], "mixed")


def test_type_and_research_flag_can_change_after_creation(client):
    made = _create(client).json()
    changed = client.put(
        f"/writing/articles/{made['id']}/type",
        json={"pageType": "product", "researchMode": True},
        headers=HEADERS,
    ).json()
    assert (changed["pageType"], changed["researchMode"]) == ("product", True)
    again = client.get(f"/writing/articles/{made['id']}", headers=HEADERS).json()
    assert (again["pageType"], again["researchMode"]) == ("product", True)


def test_type_change_refuses_unknown_types_and_missing_articles(client):
    made = _create(client).json()
    bad = client.put(f"/writing/articles/{made['id']}/type", json={"pageType": "research", "researchMode": False}, headers=HEADERS)
    assert bad.status_code == 422
    missing = client.put("/writing/articles/9999/type", json={"pageType": "blog", "researchMode": False}, headers=HEADERS)
    assert missing.status_code == 404


def _fake_read(monkeypatch, result=None, error=None):
    from writer import routes_articles
    from writer.source_reader import SourceReadError

    class Fake:
        def __init__(self, settings): pass
        def _check(self, url):
            if error:
                raise SourceReadError(error)
        def read(self, url):
            if error:
                raise SourceReadError(error)
            return result or {"snapshot": {"title": "Hộp carton", "metaDescription": "", "slug": "hop-carton", "wordCount": 120, "headings": [], "fetchedAt": "2026-12-12T00:00:00+00:00"}, "text": "nội dung", "suggestedKeyword": "hộp carton"}

    monkeypatch.setattr(routes_articles, "SourceReader", Fake)


def test_rewrite_preview_returns_the_snapshot_without_the_full_text(client, monkeypatch):
    _fake_read(monkeypatch)
    out = client.post("/writing/articles/rewrite/preview", json={"url": "https://hupuna.com/hop-carton/"}, headers=HEADERS)
    assert out.status_code == 200
    body = out.json()
    assert body["suggestedKeyword"] == "hộp carton" and "text" not in body


def test_rewrite_preview_explains_why_a_link_is_refused(client, monkeypatch):
    _fake_read(monkeypatch, error="Link không hợp lệ hoặc máy chủ không được phép")
    out = client.post("/writing/articles/rewrite/preview", json={"url": "https://example.com/x"}, headers=HEADERS)
    assert out.status_code == 422
    assert "không được phép" in out.text


def test_a_rewrite_article_needs_a_link_and_keeps_it(client, monkeypatch):
    _fake_read(monkeypatch)
    missing = _create(client, pageType="rewrite")
    assert missing.status_code == 422
    made = _create(client, pageType="rewrite", sourceUrl="https://hupuna.com/hop-carton/")
    assert made.status_code == 200
    body = made.json()
    assert (body["pageType"], body["sourceUrl"]) == ("rewrite", "https://hupuna.com/hop-carton/")
    other = _create(client, pageType="blog", sourceUrl="https://hupuna.com/x/").json()
    assert other["sourceUrl"] is None


def _article(client, **extra):
    return client.post("/writing/articles", json={"focusKeyword": "thùng carton", "groupId": 36} | extra,
                       headers=HEADERS).json()


def _products(client, article_id, ids):
    return client.put(f"/writing/articles/{article_id}/products", json={"productIds": ids}, headers=HEADERS)


def test_the_product_list_of_an_article_is_saved_reset_and_duplicated(client):
    made = _article(client)
    assert made["productIds"] is None
    assert _products(client, made["id"], [3, 5]).json()["productIds"] == [3, 5]
    copy = client.post(f"/writing/articles/{made['id']}/duplicate", headers=HEADERS).json()
    assert copy["productIds"] == [3, 5]
    assert _products(client, made["id"], None).json()["productIds"] is None
    assert _products(client, made["id"], []).json()["productIds"] == []


def test_the_product_list_rejects_duplicates_bad_ids_and_too_many(client):
    made = _article(client)
    for bad in ([1, 1], [0], [-2], list(range(1, 22)), ["a"]):
        assert _products(client, made["id"], bad).status_code == 422, bad
    assert client.put(f"/writing/articles/{made['id']}/products", json={}, headers=HEADERS).status_code == 422
    assert _products(client, 999, [1]).status_code == 404


def test_the_product_list_is_held_like_the_facts_while_the_article_is_busy(client, store):
    from writer.sse import acquire  # the lock the AI routes take

    made = _article(client)
    acquire(store, made["id"])
    assert _products(client, made["id"], [1]).status_code == 409


def test_the_product_route_shows_what_the_writer_will_use(client, be):
    be.products_data = [
        {"id": 1, "name": "Thùng carton 3 lớp", "url": "u1", "price": "12000", "syncedAt": "2026-12-14T08:00:00Z"},
        {"id": 2, "name": "Băng keo trong", "url": "u2", "syncedAt": "2026-12-14T08:00:00Z"},
    ]
    made = _article(client)
    auto = client.get(f"/writing/articles/{made['id']}/products", headers=HEADERS).json()
    assert auto == {"auto": True, "items": [
        {"id": 1, "name": "Thùng carton 3 lớp", "price": "12000", "syncedAt": "2026-12-14T08:00:00Z"}],
        "storedIds": None}
    _products(client, made["id"], [2])
    chosen = client.get(f"/writing/articles/{made['id']}/products", headers=HEADERS).json()
    assert chosen["auto"] is False and [i["id"] for i in chosen["items"]] == [2]
    assert chosen["items"][0]["price"] is None and chosen["storedIds"] == [2]
    assert auto["storedIds"] is None


def test_the_product_route_fails_instead_of_showing_an_empty_list_when_the_catalog_is_down(client, be):
    from writer.be_client import BeError

    be.products_data = [{"id": 1, "name": "Thùng carton", "url": "u"}]
    made = _article(client)
    _products(client, made["id"], [1, 7])
    be.products_error = BeError("down")
    assert client.get(f"/writing/articles/{made['id']}/products", headers=HEADERS).status_code == 502
    be.products_error = None
    got = client.get(f"/writing/articles/{made['id']}/products", headers=HEADERS).json()
    assert got["storedIds"] == [1, 7] and [i["id"] for i in got["items"]] == [1]  # 7 left the catalog but stays saved


def _finished(**over):
    return {
        "focusKeyword": "băng dính  trong", "secondaryKeywords": ["băng keo trong"], "groupId": 3,
        "pageType": "blog", "intent": "commercial", "facts": "", "competitorRunId": None,
        "draft": {
            "draft": {"title": "Băng dính trong", "h1": "Băng dính trong là gì", "meta": "Mô tả", "slug": "bang-dinh-trong",
                      "focusKeyword": "băng dính trong", "intro": "Mở bài.",
                      "sections": [{"heading": "Cấu tạo", "level": 2, "text": "Xem băng dính dán thùng."},
                                   {"heading": "Màng", "level": 3, "text": "Màng BOPP."}]},
            "faq": [{"question": "Có bền không?", "answer": "Có."}], "incomplete": [],
            "links": [{"sectionIndex": 0, "anchor": "băng dính dán thùng", "url": "https://hupuna.com/b", "kind": "internal"}],
        }, "images": [{"shot": "Cuộn băng dính trên thùng", "alt": "Băng dính trong", "sectionIndex": -1}], **over,
    }


def test_import_saves_a_finished_article_as_an_editable_draft(client, store, be):
    created = client.post("/writing/articles/import", json=_finished(), headers=HEADERS)
    assert created.status_code == 200, created.text
    url = f"/writing/articles/{created.json()['id']}"
    article = client.get(url, headers=HEADERS).json()
    assert (article["status"], article["focusKeyword"]) == ("draft", "băng dính trong")
    assert [s["heading"] for s in article["outline"]["outline"]["sections"]] == ["Cấu tạo", "Màng"]
    assert article["draft"]["links"][0]["url"] == "https://hupuna.com/b"
    assert [image["alt"] for image in article["images"]] == ["Băng dính trong"]
    assert be.article_calls[-1]["useJudge"] is False
    # The usual steps go on from here: edit by hand, then approve.
    doc = article["draft"]
    doc["draft"]["intro"] = "Mở bài mới."
    assert client.put(f"{url}/draft", json=doc, headers=HEADERS).status_code == 200
    current = client.get(url, headers=HEADERS).json()["draftVersionId"]
    approved = client.post(f"{url}/approve", json={"draftVersionId": current, "expectedRevision": None}, headers=HEADERS)
    assert approved.status_code == 200, approved.text


def test_a_failed_import_leaves_no_article(client, store, be, monkeypatch):
    from writer.be_client import BeError

    def down(*_args, **_kwargs):
        raise BeError("API chưa chạy")

    monkeypatch.setattr(be, "check_article", down)
    assert client.post("/writing/articles/import", json=_finished(), headers=HEADERS).status_code == 502
    assert store.list_articles(None, None) == []
    assert client.post("/writing/articles/import", json=_finished(pageType="rewrite", sourceUrl="https://a.vn/b"),
                       headers=HEADERS).status_code == 400

"""Looking things up on the web with the owner's Claude."""
import json
from types import SimpleNamespace

import httpx
import pytest
from fakes import HEADERS, events, outline
from test_reading import reading

from writer.claude_cli import PASSWORD, PROVIDER
from writer.llm import MODEL_OVERRIDE
from writer.research_service import ResearchService

FOUND = {"summary": "Khay giấy", "facts": [
    {"text": "Khay giấy cứng giữ dáng tốt.", "sourceUrl": "https://a.vn/khay", "excerpt": "Khay giấy cứng giữ dáng tốt."}],
    "sources": [{"title": "Khay giấy", "url": "https://a.vn/khay"}]}


def test_the_owners_claude_reads_the_web_and_no_shared_key_is_used():
    asked, logged = [], []

    def answer(request: httpx.Request) -> httpx.Response:
        asked.append(request)
        return httpx.Response(200, text=f"event: result\ndata: {json.dumps({'text': json.dumps(FOUND)})}\n\n")
    settings = SimpleNamespace(be_url="http://be", api_key="k" * 32, auth_secret="", model_planning="gpt", research_max_tokens=100,
                               research_timeout=5, opencode_base_url="http://khong-goi", opencode_api_key="")
    service = ResearchService(SimpleNamespace(log_call=lambda *a: logged.append(a)), settings, httpx.Client(transport=httpx.MockTransport(answer)))
    tokens = MODEL_OVERRIDE.set((PROVIDER, f"{PROVIDER}/sonnet")), PASSWORD.set("mk")
    try:
        data = service.run({"focus_keyword": "khay giấy", "secondary": []})
    finally:
        MODEL_OVERRIDE.reset(tokens[0])
        PASSWORD.reset(tokens[1])
    assert [str(r.url) for r in asked] == ["http://be/claude-cli/complete"]
    assert json.loads(asked[0].content)["web"] is True and asked[0].headers["x-admin-password"] == "mk"
    assert data["facts"][0]["sourceUrl"] == data["sources"][0]["url"] == "https://a.vn/khay"
    assert data["evidence"] == [] and logged[0][1] == f"{PROVIDER}/sonnet"


@pytest.mark.parametrize("read,searches", [(True, 0), (False, 1)])
def test_the_web_is_not_searched_again_after_the_top_pages_were_read(client, llm, be, monkeypatch, read, searches):
    ran = []
    monkeypatch.setattr("writer.outline_service.product_profile", lambda *args: {"listed": False})
    monkeypatch.setattr("writer.outline_service.reading_of", lambda *args: reading() if read else None)
    monkeypatch.setattr("writer.outline_service.ResearchService.run", lambda self, article: ran.append(1) or {"summary": "", "facts": [], "sources": []})
    article = client.post("/writing/articles", json={"focusKeyword": "xốp nổ", "groupId": 1}, headers=HEADERS).json()["id"]
    llm.answers = [outline(), outline()]
    assert events(client.post(f"/writing/articles/{article}/outline/generate", headers=HEADERS))[-1][0] == "done"
    assert len(ran) == searches

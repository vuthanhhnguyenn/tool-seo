import json
from datetime import datetime, timezone
import httpx
from pydantic import BaseModel, Field, ValidationError
from writer.config import Settings
from writer.prompts import load_prompt
from writer.store import Store
class ResearchFact(BaseModel):
    text: str
    sourceUrl: str
class ResearchSource(BaseModel):
    title: str
    url: str
class ResearchResult(BaseModel):
    summary: str
    facts: list[ResearchFact] = Field(default_factory=list)
    sources: list[ResearchSource] = Field(default_factory=list)
    searchedAt: str = ""
class ResearchError(Exception): pass
class ResearchService:
    def __init__(self, store: Store, settings: Settings, http: httpx.Client | None = None):
        self.store, self.settings = store, settings
        self.http = http or httpx.Client(timeout=settings.research_timeout)
    def run(self, article: dict) -> dict:
        prompt = load_prompt("planner", task="research")
        keyword = " ".join([article["focus_keyword"], *(article.get("secondary") or [])])
        source = article.get("source")
        if source:
            headings = "; ".join(h.get("text", "") for h in source.get("headings", []))
            keyword += "\n<bai_cu_can_lam_moi>\nTiêu đề: " + source.get("title", "") + "\nHeading cũ: " + headings + "\nHãy tìm thông tin mới, số liệu đã đổi, ý còn thiếu và ý lỗi thời.\n</bai_cu_can_lam_moi>"
        body = {"model": self.settings.model_planning, "input": keyword + "\n" + prompt.task, "max_output_tokens": self.settings.research_max_tokens, "reasoning": {"effort": "low"}, "tools": [{"type": "web_search"}]}
        last = None
        for _ in range(2):
            try:
                response = self.http.post(self.settings.opencode_base_url.rstrip("/") + "/v1/responses", headers={"Authorization": "Bearer " + self.settings.opencode_api_key}, json=body)
                response.raise_for_status(); payload = response.json(); text = ""
                for item in payload.get("output", []):
                    for content in item.get("content", []):
                        if content.get("type") in ("output_text", "text"): text += content.get("text", "")
                data = json.loads(text[text.find("{"):text.rfind("}") + 1]); result = ResearchResult.model_validate(data).model_dump(); result["searchedAt"] = datetime.now(timezone.utc).isoformat()
                self.store.log_call("research", self.settings.model_planning, prompt.version, None, None, None, None, True, None, None); return result
            except httpx.TimeoutException as error:
                # A timeout already cost the full wait: trying again would double it.
                raise ResearchError("Tìm tài liệu quá lâu, hãy thử lại") from error
            except (httpx.HTTPError, ValueError, json.JSONDecodeError, ValidationError) as error: last = error
        raise ResearchError("Tìm tài liệu thất bại: " + str(last))

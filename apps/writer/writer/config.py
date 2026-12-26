import json
from pathlib import Path

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from writer.encyclopedia import is_encyclopedia


def _fallback_api_env(key: str) -> str:
    """Read GEMINI_API_KEY / GROQ_API_KEY from sibling apps/api/.env if not set in apps/writer/.env."""
    path = Path(__file__).resolve().parents[2] / "api" / ".env"
    if not path.is_file():
        return ""
    prefix = f"{key}="
    try:
        for line in path.read_text(encoding="utf-8").splitlines():
            stripped = line.strip()
            if stripped.startswith(prefix):
                return stripped[len(prefix):].strip().strip('"').strip("'")
    except OSError:
        return ""
    return ""


_EXTERNAL_LINKS = Path(__file__).resolve().parent / "external-links.json"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    writer_port: int = 4100
    api_key: str = Field(min_length=32)
    be_url: str = "http://127.0.0.1:4000"
    site_url: str = "https://hupuna.com"
    rewrite_allowed_hosts: str = ""
    # Same value as the API's AUTH_SECRET; set it when the API has login on.
    auth_secret: str = ""
    # OpenCode Go, read through its Anthropic-style endpoint (<base>/v1/messages).
    opencode_api_key: str = ""
    opencode_base_url: str = "https://opencode.ai/zen/go"
    gemini_api_key: str = ""
    groq_api_key: str = ""

    def resolved_gemini_key(self) -> str:
        return self.gemini_api_key.strip() or _fallback_api_env("GEMINI_API_KEY")

    def resolved_groq_key(self) -> str:
        return self.groq_api_key.strip() or _fallback_api_env("GROQ_API_KEY")
    # Each task uses the model that suits it (see TASK_KIND in llm.py).
    model_planning: str = "claude-haiku-5-5"
    model_writing: str = "claude-haiku-5-5"
    model_polish: str = "claude-haiku-5-5"
    # The editing pass over the finished draft (refine).
    model_editing: str = "claude-haiku-5-5"
    model_light: str = "claude-haiku-5-5"
    writing_batch_live_enabled: bool = False
    writing_batch_provider_id: str = ""
    # Outside links the user allows, as JSON [{"title": "...", "url": "..."}], added to external-links.json.
    external_links: str = "[]"
    writer_effort: str = "low"
    # Reasoning effort of GPT models (medium was as good as high on trials, and faster).
    writer_gpt_effort: str = "medium"
    # Gửi mọi lượt gọi dạng stream (cần với 9router, nó trả luồng SSE kể cả khi không xin).
    writer_stream_calls: bool = False
    # Ép model gọi công cụ khi trả JSON (tool_choice any): nhanh hơn nhiều trên hhtech.
    writer_force_tool: bool = True
    # Số phần của một bài được viết cùng lúc.
    writer_concurrency: int = 4
    # Số mục của một cụm viết cùng lúc; cụm sau đọc chữ các cụm trước (1 = viết lần lượt).
    writer_cluster: int = 2
    # Whether the editing pass runs after drafting.
    writer_refine: bool = True
    # Same values as MONGODB_URI and MONGODB_DB of apps/api.
    mongodb_uri: str = ""
    mongodb_db: str = "seo"
    # Cleaned product documents, one markdown file each (see writer/knowledge.py).
    knowledge_dir: str = "./data/knowledge"
    research_max_tokens: int = 6000
    research_timeout: float = 200
    assistant_max_tokens: int = 1500
    assistant_timeout: float = 40

    @model_validator(mode="after")
    def _add_known_links(self) -> "Settings":
        """The pages every article may link to, next to the ones set for this server."""
        try:
            own = json.loads(self.external_links or "[]")
        except ValueError:
            own = []
        own = [item for item in own if isinstance(item, dict) and not is_encyclopedia(str(item.get("url")))] if isinstance(own, list) else []
        urls = {item.get("url") for item in own}
        known = json.loads(_EXTERNAL_LINKS.read_text(encoding="utf-8"))
        self.external_links = json.dumps(own + [item for item in known if item["url"] not in urls], ensure_ascii=False)
        return self

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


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
    # Each task uses the model that suits it (see TASK_KIND in llm.py).
    model_planning: str = "claude-haiku-5-5"
    model_writing: str = "claude-haiku-5-5"
    model_polish: str = "claude-haiku-5-5"
    # The editing pass over the finished draft (refine).
    model_editing: str = "claude-haiku-5-5"
    model_light: str = "claude-haiku-5-5"
    writing_batch_live_enabled: bool = False
    writing_batch_provider_id: str = ""
    # Outside links the user allows, as JSON [{"title": "...", "url": "..."}]; empty means none are suggested.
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

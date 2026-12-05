from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    writer_port: int = 4100
    api_key: str = Field(min_length=32)
    be_url: str = "http://127.0.0.1:4000"
    claude_api: str = ""
    claude_base_url: str = "https://hhtechapi.com"
    writer_model: str = "claude-sonnet-5-5"
    writer_effort: str = "low"
    database_path: str = "./data/writer.db"

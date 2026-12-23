"""The model chosen for each writing task on the admin page.

The API (apps/api/src/core/llm/ai-settings.service.ts) saves these settings and seals the keys
(secret-box.ts, same format as `open_sealed`); the writer only reads them.
"""

import base64
import inspect
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from pymongo.errors import PyMongoError

SETTINGS_ID = "ai_config"
CACHE_SECONDS = 15

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Choice:
    client: object
    model: str
    secret: str


def open_sealed(sealed: str, secret: str) -> str | None:
    """None when the text was sealed under another secret or was changed."""
    try:
        version, iv, data = sealed.split(":")
        if version != "v1":
            return None
        key = HKDF(SHA256(), 32, salt=b"", info=b"seo-ai-settings").derive(secret.encode())
        return AESGCM(key).decrypt(base64.b64decode(iv), base64.b64decode(data), None).decode()
    except (ValueError, InvalidTag):
        return None


class AiSettings:
    def __init__(self, collection, secret: str, make_client: Callable[[str, str], object],
                 clock: Callable[[], float] = time.monotonic):
        self.collection, self.secret, self.make_client, self.clock = collection, secret, make_client, clock
        self._value: dict = {}
        self._read_at: float | None = None
        self._clients: dict[tuple[str, str], object] = {}

    def _settings(self) -> dict:
        if self._read_at is None or self.clock() - self._read_at >= CACHE_SECONDS:
            try:
                doc = self.collection.find_one({"_id": SETTINGS_ID})
                self._value = (doc or {}).get("value") or {}
            except PyMongoError as error:
                # Writing goes on with the last settings read.
                log.warning("Không đọc được cấu hình AI: %s", type(error).__name__)
            self._read_at = self.clock()
        return self._value

    def _build_client(self, key: str, base_url: str, kind: str) -> object:
        cache_key = (key, base_url, kind)
        if cache_key not in self._clients:
            params = len(inspect.signature(self.make_client).parameters)
            self._clients[cache_key] = self.make_client(key, base_url, kind) if params >= 3 else self.make_client(key, base_url)
        return self._clients[cache_key]

    def for_kind(self, kind: str) -> Choice | None:
        """None means: use the model from the environment."""
        settings = self._settings()
        refs = (settings.get("routes") or {}).get(f"writer-{kind}") or []
        if not refs:
            return None
        provider = (settings.get("providers") or {}).get(refs[0]["providerId"]) or {}
        key = open_sealed(provider.get("key") or "", self.secret)
        base_url = provider.get("baseUrl")
        pkind = provider.get("kind")
        if not key or not base_url or pkind not in ("anthropic", "openai") or provider.get("enabled") is False:
            log.warning("Model đã chọn cho writer-%s không dùng được, dùng model mặc định", kind)
            return None
        return Choice(self._build_client(key, base_url, pkind), refs[0]["model"], key)

    def for_provider(self, provider_id: str, model: str) -> Choice | None:
        """Resolve an explicit per-request provider + model override."""
        clean_model = (model or "").strip()
        if not provider_id or not clean_model:
            return None
        settings = self._settings()
        provider = (settings.get("providers") or {}).get(provider_id) or {}
        key = open_sealed(provider.get("key") or "", self.secret)
        base_url = provider.get("baseUrl")
        pkind = provider.get("kind")
        if not key or not base_url or pkind not in ("anthropic", "openai") or provider.get("enabled") is False:
            log.warning("Provider %s không dùng được cho override, quay về mặc định", provider_id)
            return None
        return Choice(self._build_client(key, base_url, pkind), clean_model, key)

    def list_writer_providers(self) -> list[dict]:
        """Safe provider metadata for UI pickers (never returns secrets or base URLs)."""
        settings = self._settings()
        providers = settings.get("providers") or {}
        routes = settings.get("routes") or {}
        routed_by_provider: dict[str, list[str]] = {}
        for feature_id, refs in routes.items():
            if not str(feature_id).startswith("writer-") or not isinstance(refs, list):
                continue
            for ref in refs:
                if isinstance(ref, dict) and ref.get("providerId") and ref.get("model"):
                    routed_by_provider.setdefault(str(ref["providerId"]), []).append(str(ref["model"]))
        result: list[dict] = []
        for pid, provider in providers.items():
            if not isinstance(provider, dict):
                continue
            if provider.get("kind") not in ("anthropic", "openai") or provider.get("enabled") is False:
                continue
            if not provider.get("baseUrl") or not open_sealed(provider.get("key") or "", self.secret):
                continue
            raw_models = [
                *(provider.get("models") or []),
                *routed_by_provider.get(pid, []),
            ]
            models = list(dict.fromkeys(str(m).strip() for m in raw_models if str(m).strip()))
            result.append({
                "id": str(pid),
                "name": str(provider.get("name") or pid),
                "models": models,
            })
        return result

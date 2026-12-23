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

from writer.be_client import BeError

SETTINGS_ID = "ai_config"
CACHE_SECONDS = 15
SHARED_SECONDS = 60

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
                 clock: Callable[[], float] = time.monotonic,
                 shared: Callable[[], list[dict]] | None = None):
        self.collection, self.secret, self.make_client, self.clock = collection, secret, make_client, clock
        self._value: dict = {}
        self._read_at: float | None = None
        # Providers whose key is set on the API server, which this service cannot read from the database.
        self.shared = shared
        self._shared: dict[str, dict] = {}
        self._shared_at: float | None = None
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

    def _shared_providers(self) -> dict[str, dict]:
        if self.shared and (self._shared_at is None or self.clock() - self._shared_at >= SHARED_SECONDS):
            try:
                self._shared = {str(provider["id"]): provider for provider in self.shared()}
            except BeError as error:
                # The last list read stays in use.
                log.warning("Không đọc được nhà cung cấp AI từ API: %s", error)
            self._shared_at = self.clock()
        return self._shared

    def _access(self, provider_id: str) -> tuple[str, str, str] | None:
        """Key, base URL and kind of a usable provider: saved on the admin page, else set on the API server."""
        saved = (self._settings().get("providers") or {}).get(provider_id) or {}
        if saved.get("enabled") is False:
            return None
        key = open_sealed(saved.get("key") or "", self.secret)
        if key and saved.get("baseUrl"):
            found = (key, saved["baseUrl"], saved.get("kind"))
        else:
            provider = self._shared_providers().get(provider_id) or {}
            found = (provider.get("apiKey"), provider.get("baseUrl"), provider.get("kind"))
        return found if found[0] and found[1] and found[2] in ("anthropic", "openai") else None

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
        access = self._access(refs[0]["providerId"])
        if not access:
            log.warning("Model đã chọn cho writer-%s không dùng được, dùng model mặc định", kind)
            return None
        return Choice(self._build_client(*access), refs[0]["model"], access[0])

    def for_provider(self, provider_id: str, model: str) -> Choice | None:
        """Resolve an explicit per-request provider + model override."""
        clean_model = (model or "").strip()
        if not provider_id or not clean_model:
            return None
        access = self._access(provider_id)
        if not access:
            log.warning("Provider %s không dùng được cho override, quay về mặc định", provider_id)
            return None
        return Choice(self._build_client(*access), clean_model, access[0])

    def list_writer_providers(self) -> list[dict]:
        """Safe provider metadata for UI pickers (never returns secrets or base URLs)."""
        settings = self._settings()
        # The API's list already has the saved providers; the database alone is enough while it is unreachable.
        providers = {**(settings.get("providers") or {}), **self._shared_providers()}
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
            if not self._access(str(pid)):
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

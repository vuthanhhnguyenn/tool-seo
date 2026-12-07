"""What the writer asks the Nest API: catalog, company, existing posts and the rule checks."""

import base64
import hashlib
import hmac
import json
import time

import httpx

from writer.config import Settings

# Rule checks that include the AI judge are slow.
TIMEOUT = 120.0


class BeError(Exception):
    pass


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def sign_jwt(secret: str, now: int | None = None) -> str:
    """HS256 token the API's guard accepts (same shape as packages/shared/src/jwt.ts)."""
    now = int(time.time()) if now is None else now
    payload = {"sub": "writer", "iat": now, "exp": now + 300, "iss": "seo-tool"}
    head = _b64(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = _b64(json.dumps(payload, separators=(",", ":")).encode())
    sig = hmac.new(secret.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest()
    return f"{head}.{body}.{_b64(sig)}"


class BeClient:
    def __init__(self, base_url: str, api_key: str, http: httpx.Client | None = None, auth_secret: str = ""):
        self.base = base_url.rstrip("/")
        self.headers = {"x-api-key": api_key}
        self.auth_secret = auth_secret
        self.http = http or httpx.Client(timeout=TIMEOUT)

    def _call(self, method: str, path: str, **kwargs):
        try:
            headers = dict(self.headers)
            if self.auth_secret:
                headers["Authorization"] = f"Bearer {sign_jwt(self.auth_secret)}"
            response = self.http.request(method, self.base + path, headers=headers, **kwargs)
            response.raise_for_status()
            return response.json()
        except httpx.HTTPStatusError as error:
            raise BeError(f"API {path} lỗi {error.response.status_code}") from None
        except (httpx.HTTPError, ValueError) as error:
            raise BeError(f"Không đọc được {path}: {type(error).__name__}") from None

    def products(self, group_id: int) -> list[dict]:
        return self._call("GET", "/catalog/products", params={"groupId": group_id})

    def company(self) -> dict:
        return self._call("GET", "/settings/company")

    def site_posts(self, q: str) -> list[dict]:
        return self._call("GET", "/catalog/posts", params={"q": q})

    def check_outline(self, body: dict) -> dict:
        return self._call("POST", "/rules/check-outline", json=body)

    def check_article(self, body: dict) -> dict:
        return self._call("POST", "/rules/check", json=body)


def make_be_client(settings: Settings) -> BeClient:
    return BeClient(settings.be_url, settings.api_key, auth_secret=settings.auth_secret)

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
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        # None khi lỗi mạng; số HTTP khi API trả lỗi.
        self.status = status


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


def _reason(response: httpx.Response) -> str:
    """What the picture search says went wrong; other callers word their own errors."""
    if "/image-sources/" not in response.request.url.path:
        return ""
    try:
        return str(response.json().get("message") or "")
    except (ValueError, AttributeError):
        return ""


class BeClient:
    def __init__(self, base_url: str, api_key: str, http: httpx.Client | None = None, auth_secret: str = ""):
        self.base = base_url.rstrip("/")
        self.headers = {"x-api-key": api_key}
        self.auth_secret = auth_secret
        self.http = http or httpx.Client(timeout=TIMEOUT)
        self._products_cache: list[dict] | None = None
        self._products_cached_at = 0.0

    def _call(self, method: str, path: str, **kwargs):
        try:
            headers = dict(self.headers)
            if path == "/ai-models/internal":
                headers["x-internal-key"] = self.headers["x-api-key"]
            if self.auth_secret:
                headers["Authorization"] = f"Bearer {sign_jwt(self.auth_secret)}"
            response = self.http.request(method, self.base + path, headers=headers, **kwargs)
            response.raise_for_status()
            return response.json()
        except httpx.HTTPStatusError as error:
            raise BeError(_reason(error.response) or f"API {path} lỗi {error.response.status_code}",
                          error.response.status_code) from None
        except (httpx.HTTPError, ValueError) as error:
            raise BeError(f"Không đọc được {path}: {type(error).__name__}") from None

    def ai_providers(self) -> list[dict]:
        """AI providers the API can use, keys included; the extra header proves the caller is not the web proxy."""
        answer = self._call("GET", "/ai-models/internal", timeout=5.0)
        return answer if isinstance(answer, list) else []

    def company(self) -> dict:
        return self._call("GET", "/settings/company")

    def site_posts(self, q: str) -> list[dict]:
        return self._call("GET", "/catalog/posts", params={"q": q})

    def site_outlines(self, q: str) -> list[dict]:
        try:
            answer = self._call("GET", "/catalog/outlines", params={"q": q})
        except BeError:
            return []
        return answer if isinstance(answer, list) else []

    def products(self) -> list[dict]:
        """Return the catalog products, cached briefly to avoid a request per article."""
        now = time.monotonic()
        if self._products_cache is not None and now - self._products_cached_at < 600:
            return self._products_cache
        products = self._call("GET", "/catalog/products")
        if not isinstance(products, list):
            raise BeError("Dữ liệu sản phẩm không hợp lệ")
        self._products_cache = products
        self._products_cached_at = now
        return products

    def link_targets(self, terms: list[str]) -> list[dict]:
        return self._call("GET", "/catalog/link-targets", params=[("q", t) for t in terms if t.strip()])

    def term_pages(self, names: list[str]) -> list[dict]:
        """Bài trên website có thể cho biết vật trong từ khóa là gì."""
        return self.link_targets(names)

    def site_images(self, q: str) -> list[dict]:
        return self._images("site", q)["items"]

    def free_images(self, q: str) -> dict:
        """`items` from every library that answered, `unavailable` with the others."""
        return self._images("free", q)

    def web_images(self, q: str, scope: str = "web") -> list[dict]:
        """Google Images, paid. `site`: only the company website's own pictures."""
        return self._images("web", q, scope=scope)["items"]

    def _images(self, kind: str, q: str, **more: str) -> dict:
        answer = self._call("GET", f"/image-sources/{kind}", params={"q": q, **more}, timeout=70.0)
        if not isinstance(answer, dict) or not isinstance(answer.get("items"), list):
            raise BeError("Kết quả tìm ảnh không hợp lệ")
        return answer

    def free_image(self, image_id: str) -> dict:
        return self._call("GET", "/image-sources/free/item", params={"id": image_id})

    def site_image_listed(self, url: str) -> bool:
        """Whether the website's own API listed this picture; false when the API cannot tell."""
        try:
            return bool(self._call("GET", "/image-sources/site/listed", params={"url": url}).get("listed"))
        except BeError:
            return False

    def check_outline(self, body: dict) -> dict:
        return self._call("POST", "/rules/check-outline", json=body)

    def writing_config(self, phase: str) -> dict:
        return self._call("GET", "/rules/writing-config", params={"phase": phase}, timeout=3.0)

    def check_article(self, body: dict) -> dict:
        return self._call("POST", "/rules/check", json=body)

    def competitor_handoff(self, run_id: int) -> dict | None:
        """None khi lượt bị xóa (404) hoặc chưa có so sánh/insight (409); lỗi khác vẫn nổi lên."""
        try:
            return self._call("GET", f"/competitors/runs/{run_id}/handoff")
        except BeError as error:
            if error.status in (404, 409):
                return None
            raise

    def competitor_report(self, run_id: int) -> dict | None:
        """None khi lượt không đọc được (bị xóa hoặc lỗi bất kỳ)."""
        try:
            return self._call("GET", f"/competitors/runs/{run_id}/report")
        except BeError:
            return None

    def competitor_semantic(self, run_id: int) -> dict | None:
        """GET competitors/runs/:id/semantic-keywords; thân rỗng, null hoặc lỗi → None."""
        try:
            pack = self._call("GET", f"/competitors/runs/{run_id}/semantic-keywords")
        except BeError:
            return None
        return pack if isinstance(pack, dict) and isinstance(pack.get("items"), list) else None

    def competitor_reading(self, run_id: int) -> dict | None:
        """Kết quả đọc hết bài top; lượt cũ chưa đọc, thân rỗng hoặc lỗi → None."""
        try:
            reading = self._call("GET", f"/competitors/runs/{run_id}/reading")
        except BeError:
            return None
        return reading if isinstance(reading, dict) and isinstance(reading.get("sources"), list) else None

    def suggest(self, queries: list[str]) -> list[str]:
        """POST /search/suggest; lỗi thì trả rỗng, nhóm long-tail chỉ còn PAA và đối thủ."""
        try:
            answer = self._call("POST", "/search/suggest", json={"queries": queries})
        except BeError:
            return []
        suggestions = answer.get("suggestions") if isinstance(answer, dict) else None
        return [s for s in suggestions if isinstance(s, str)] if isinstance(suggestions, list) else []


def make_be_client(settings: Settings) -> BeClient:
    return BeClient(settings.be_url, settings.api_key, auth_secret=settings.auth_secret)

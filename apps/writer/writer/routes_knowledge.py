"""CRUD endpoints for Hupuna product knowledge markdown files used by the writer."""

from datetime import datetime, timezone
import os
import re
from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from writer.auth import require_internal_key
from writer.errors import ApiError
from writer.knowledge import KEYWORD_PREFIX, MAX_CHARS
from writer.product_notes import note_key
from writer.product_profile import product_profile
from writer.site_products import selected_products
from writer.templates import frame_of, frame_text, sheets_for, sheets_text
from writer.term_sense import sense_doc
from writer.understanding import understand

router = APIRouter(prefix="/writing/knowledge", dependencies=[Depends(require_internal_key)])

User = Depends(require_internal_key)

SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,79}$")


class KnowledgePayload(BaseModel):
    keywords: list[str] = Field(min_length=1)
    body: str = Field(min_length=1, max_length=MAX_CHARS)


class TopicQuestion(BaseModel):
    keyword: str = Field(min_length=1, max_length=200)
    secondary: list[str] = Field(default_factory=list, max_length=50)
    pageType: Literal["blog", "product"] = "blog"
    frame: str = "auto"


class ProductNote(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    meaning: str = Field(min_length=1, max_length=2000)
    sells: Literal["yes", "no", "unknown"] = "unknown"
    details: str = Field(default="", max_length=4000)


def _validate_slug(slug: str) -> str:
    clean = slug.strip().lower()
    if not SLUG_RE.match(clean):
        raise ApiError(
            400,
            "INVALID_SLUG",
            "Tên file chỉ gồm chữ thường không dấu, số và dấu gạch ngang (ví dụ: hop-carton).",
        )
    return clean


def _read_doc(path: str, slug: str) -> dict | None:
    try:
        raw = open(path, encoding="utf-8-sig").read()
        mtime = os.path.getmtime(path)
    except (UnicodeDecodeError, OSError):
        return None
    first, _, rest = raw.partition("\n")
    first = first.strip()
    if not first.startswith(KEYWORD_PREFIX):
        return None
    keywords = [k.strip() for k in first[len(KEYWORD_PREFIX):].split(",") if k.strip()]
    body = rest.strip()
    updated_at = datetime.fromtimestamp(mtime, tz=timezone.utc).isoformat()
    return {
        "slug": slug,
        "keywords": keywords,
        "body": body,
        "chars": len(body),
        "updatedAt": updated_at,
    }


@router.get("")
def list_knowledge(request: Request) -> dict:
    directory = request.app.state.settings.knowledge_dir
    if not os.path.isdir(directory):
        return {"items": []}
    items: list[dict] = []
    for name in sorted(os.listdir(directory)):
        if not name.endswith(".md"):
            continue
        slug = name[:-3]
        if not SLUG_RE.match(slug):
            continue
        doc = _read_doc(os.path.join(directory, name), slug)
        if doc is not None:
            items.append(doc)
    return {"items": items}


@router.post("/topic")
def read_topic(body: TopicQuestion, request: Request) -> dict:
    """What a keyword really names: pages that explain the thing, and the products that are that thing."""
    be = request.app.state.be
    article = {"focus_keyword": body.keyword, "secondary": body.secondary}
    store = request.app.state.store
    profile = product_profile(be, article, store)
    frame = frame_of(store, article | {"page_type": body.pageType, "style": {"frame": body.frame}})
    return {"listed": profile["listed"], "profile": profile["text"], "prices": profile["prices"], "confirmed": profile["confirmed"], "sense": (sense_doc(be, body.keyword) or {}).get("text", ""),
            "frame": frame_text(frame), "sheet": sheets_text(sheets_for(store, body.keyword)),
            "productUrls": [product["url"] for product in selected_products(be, article) if product.get("url")]}


@router.post("/understanding")
def read_understanding(body: TopicQuestion, request: Request) -> dict:
    """How the AI reads the product in a keyword, and what it must ask before an article is written."""
    s = request.app.state
    return understand(s.store, s.be, s.llm, s.settings.knowledge_dir, " ".join(body.keyword.split()), body.secondary)


@router.get("/products")
def list_product_notes(request: Request) -> dict:
    return {"items": request.app.state.store.list_product_notes()}


@router.post("/products")
def save_product_note(body: ProductNote, request: Request, user: str = User) -> dict:
    key = note_key(body.name)
    if not key or not body.meaning.strip():
        raise ApiError(400, "BAD_REQUEST", "Nhập tên sản phẩm và mô tả sản phẩm là gì")
    fields = {"name": " ".join(body.name.split()), "meaning": body.meaning.strip(), "sells": body.sells, "details": body.details.strip()}
    return request.app.state.store.save_product_note(key, fields, user)


@router.delete("/products/{note_id}")
def delete_product_note(note_id: str, request: Request) -> dict:
    if not request.app.state.store.delete_product_note(note_id):
        raise ApiError(404, "NOT_FOUND", "Không tìm thấy sản phẩm này")
    return {"deleted": note_id}


@router.put("/{slug}")
def save_knowledge(slug: str, payload: KnowledgePayload, request: Request) -> dict:
    clean_slug = _validate_slug(slug)
    seen: set[str] = set()
    clean_keywords: list[str] = []
    for raw in payload.keywords:
        kw = " ".join(raw.split()).strip()
        if not kw:
            continue
        key = kw.casefold()
        if key in seen:
            continue
        seen.add(key)
        clean_keywords.append(kw)
    if not clean_keywords:
        raise ApiError(400, "INVALID_KEYWORDS", "Cần ít nhất một từ khóa kích hoạt.")

    clean_body = payload.body.strip()
    if not clean_body:
        raise ApiError(400, "INVALID_BODY", "Nội dung tài liệu không được để trống.")
    if len(clean_body) > MAX_CHARS:
        raise ApiError(400, "BODY_TOO_LONG", f"Nội dung tối đa {MAX_CHARS} ký tự.")

    directory = request.app.state.settings.knowledge_dir
    os.makedirs(directory, exist_ok=True)
    target = os.path.join(directory, f"{clean_slug}.md")
    content = f"{KEYWORD_PREFIX} {', '.join(clean_keywords)}\n\n{clean_body}\n"
    with open(target, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(content)

    doc = _read_doc(target, clean_slug)
    if doc is None:
        raise ApiError(500, "WRITE_FAILED", "Không đọc lại được tài liệu sau khi lưu.")
    return doc


@router.delete("/{slug}")
def delete_knowledge(slug: str, request: Request) -> dict:
    clean_slug = _validate_slug(slug)
    directory = request.app.state.settings.knowledge_dir
    target = os.path.join(directory, f"{clean_slug}.md")
    if not os.path.isfile(target):
        raise ApiError(404, "NOT_FOUND", "Không tìm thấy tài liệu.")
    os.remove(target)
    return {"deleted": clean_slug}

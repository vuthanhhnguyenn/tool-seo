"""Khung bài cho từng kiểu bài và phiếu cho từng loại hàng: có sẵn trong mã nguồn, người dùng sửa hoặc thêm trên web."""

import json
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

from writer.knowledge import fold
from writer.prompts import PROMPT_DIR

SHEET_DOC = "Phiếu sản phẩm"
MAX_SHEETS = 2
FALLBACK = {"product": "danh_muc", "blog": "kien_thuc"}
SHEET_PARTS = {"specs": "Thông số phải nêu", "questions": "Khách hay hỏi", "mistakes": "Không được viết sai"}
# Bài tạo trước khi có khung ghi việc này trong ghi chú.
CUSTOM_NOTE = "Dịch vụ sản xuất / gia công theo yêu cầu —"


def plain(text: str) -> str:
    return " ".join(re.findall(r"\w+", unicodedata.normalize("NFC", text).lower()))


@lru_cache(maxsize=1)
def built_in_frames() -> tuple[dict, ...]:
    """Cùng danh sách với packages/shared/src/article-frames.ts; một test giữ hai bản giống nhau."""
    listed = json.loads((Path(__file__).parent / "article-frames.json").read_text(encoding="utf-8"))
    return tuple(f | {"body": (PROMPT_DIR / "frames" / f"{f['id']}.md").read_text(encoding="utf-8").strip()} for f in listed)


@lru_cache(maxsize=1)
def built_in_sheets() -> tuple[dict, ...]:
    return tuple(json.loads((Path(__file__).parent / "product-sheets.json").read_text(encoding="utf-8")))


def _merged(built_in: tuple[dict, ...], saved: list[dict]) -> list[dict]:
    changes = {doc["id"]: doc for doc in saved}
    own = [item | changes.pop(item["id"], {}) | {"builtIn": True, "edited": item["id"] in {d["id"] for d in saved}} for item in built_in]
    return own + [doc | {"builtIn": False, "edited": False} for doc in changes.values()]


def frames(store) -> list[dict]:
    return _merged(built_in_frames(), store.list_templates("frame") if store else [])


def sheets(store) -> list[dict]:
    return _merged(built_in_sheets(), store.list_templates("sheet") if store else [])


def detect_frame(keyword: str, page_type: str) -> str:
    kind = "product" if page_type == "product" else "blog"
    text = f" {plain(keyword)}"
    return next((f["id"] for f in built_in_frames()
                 if f["pageType"] == kind and f["pattern"] and re.search(f" (?:{f['pattern']})(?= |$)", text)), FALLBACK[kind])


def frame_of(store, article: dict) -> dict:
    """Khung người dùng chọn; để tự chọn, khung đã xóa hoặc sai kiểu trang thì theo từ khóa."""
    listed = {f["id"]: f for f in frames(store)}
    page_type = article.get("page_type") or "blog"
    chosen = listed.get((article.get("style") or {}).get("frame") or "auto")
    # Bài đổi giữa trang sản phẩm và bài kiến thức thì khung cũ không còn đúng.
    if chosen and (chosen["pageType"] == "product") == (page_type == "product"):
        return chosen
    if page_type == "product" and CUSTOM_NOTE in (article.get("notes") or ""):
        return listed["dat_san_xuat"]
    return listed[detect_frame(article["focus_keyword"], page_type)]


def frame_text(frame: dict) -> str:
    return f"Khung \"{frame['name']}\":\n{frame['body']}"


def sheets_for(store, keyword: str) -> list[dict]:
    """Phiếu có tên gọi nằm trọn trong từ khóa, tên cụ thể hơn đứng trước. Có dấu thì so có dấu: "giày" không phải "giấy"."""
    typed = plain(keyword)
    same = plain if typed != fold(typed) else (lambda name: fold(plain(name)))
    found = []
    for sheet in sheets(store):
        hits = [name for name in map(same, [sheet["name"], *sheet["aliases"]]) if name and f" {name} " in f" {typed} "]
        if hits:
            found.append((-max(map(len, hits)), len(found), sheet))
    return [sheet for *_, sheet in sorted(found, key=lambda item: item[:2])][:MAX_SHEETS]


def sheets_text(found: list[dict]) -> str:
    blocks = []
    for sheet in found:
        lines = [sheet["name"]]
        for part, label in SHEET_PARTS.items():
            if sheet[part]:
                lines += [f"{label}:", *(f"- {line}" for line in sheet[part])]
        blocks.append("\n".join(lines))
    return "\n\n".join(blocks)

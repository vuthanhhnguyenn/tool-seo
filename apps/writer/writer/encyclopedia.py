"""Wikipedia chỉ để đọc lấy thông tin: không bài nào được dẫn link tới đó (người dùng yêu cầu 2026-12-26)."""

import re
from urllib.parse import urlsplit

_HOST = re.compile(r"(?:^|\.)wikipedia\.org$")
# Câu ghi nguồn tool từng thêm vào cuối mục để có chỗ gắn link.
_NOTE = re.compile(r"\s*Tài liệu tham khảo: [^.\n]*Wikipedia[^.\n]*\.")


def is_encyclopedia(url: str) -> bool:
    try:
        return bool(_HOST.search((urlsplit(url.strip()).hostname or "").lower()))
    except ValueError:
        return False


def without_encyclopedia(content: dict) -> dict:
    """Dàn ý hoặc bài đã lưu từ trước, bỏ link Wikipedia và câu ghi nguồn đi kèm. Chữ trong bài giữ nguyên."""
    cleaned = content
    links = content.get("links") or []
    kept = [link for link in links if not is_encyclopedia(link["url"])]
    if len(kept) < len(links):
        draft = content["draft"]
        sections = [{**s, "text": _NOTE.sub("", s["text"])} for s in draft["sections"]]
        cleaned = {**content, "links": kept, "draft": {**draft, "sections": sections}}
    stored = cleaned.get("linkSuggestions")
    if stored and any(is_encyclopedia(s["url"]) for s in stored.get("suggestions") or []):
        left = [s for s in stored["suggestions"] if not is_encyclopedia(s["url"])]
        cleaned = {**cleaned, "linkSuggestions": {**stored, "suggestions": left}}
    outline = cleaned.get("outline")
    if outline and any(is_encyclopedia(t["url"]) for s in outline.get("sections") or [] for t in s.get("linkTargets") or []):
        sections = [{**s, "linkTargets": [t for t in s["linkTargets"] if not is_encyclopedia(t["url"])]} if s.get("linkTargets") else s
                    for s in outline["sections"]]
        cleaned = {**cleaned, "outline": {**outline, "sections": sections}}
    return cleaned

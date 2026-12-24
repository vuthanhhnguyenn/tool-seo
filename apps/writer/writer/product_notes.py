"""Điều người dùng đã xác nhận về một sản phẩm: đứng trên mọi nguồn khác, dùng lại cho các bài sau."""

import re

from writer.keywords import product_name
from writer.knowledge import fold
from writer.site_products import bare_name

DOC_NAME = "Người dùng đã xác nhận về sản phẩm"
MAX_NOTES = 3
SELLS = {"yes": "Hupuna CÓ bán hoặc nhận làm.", "no": "Hupuna KHÔNG bán, không viết như Hupuna có bán.",
         "unknown": "Chưa rõ Hupuna có bán không, không viết như Hupuna có bán."}


def note_key(name: str) -> str:
    return "-".join(re.findall(r"\w+", fold(name)))


def thing_named(keyword: str) -> str:
    return bare_name(product_name(" ".join(keyword.split())))


def notes_for(store, keyword: str) -> list[dict]:
    """Ghi chú có tên nằm trọn trong từ khóa, tên cụ thể hơn đứng trước: "carton lạnh" dùng cho cả "khay carton lạnh"."""
    if store is None:
        return []
    wanted = f"-{note_key(keyword)}-"
    found = [note for note in store.list_product_notes() if f"-{note['id']}-" in wanted]
    return sorted(found, key=lambda note: -len(note["id"]))[:MAX_NOTES]


def confirmed_sells(notes: list[dict], keyword: str) -> str | None:
    """Có bán hay không chỉ tính khi ghi chú nói đúng vật đó, không suy từ chất liệu của nó."""
    names = {note_key(keyword), note_key(thing_named(keyword))}
    return next((note["sells"] for note in notes if note["id"] in names and note["sells"] != "unknown"), None)


def notes_text(notes: list[dict]) -> str:
    return "\n\n".join("\n".join(filter(None, [
        f"{note['name']}: {note['meaning']}", SELLS[note["sells"]], note.get("details") or ""])) for note in notes)

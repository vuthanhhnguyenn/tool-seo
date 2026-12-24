"""Trước khi viết: AI nói nó hiểu sản phẩm thế nào, và hỏi người dùng khi chưa rõ hoặc các nguồn nói khác nhau."""

import logging

from pydantic import Field

from writer.context import tagged
from writer.knowledge import load_knowledge
from writer.llm import LlmError
from writer.models import Camel
from writer.product_notes import confirmed_sells, notes_for, thing_named
from writer.product_profile import product_profile
from writer.prompts import load_prompt
from writer.term_sense import sense_doc

PROFILE_CHARS = 14000
KNOWLEDGE_CHARS = 8000


class Question(Camel):
    question: str = Field(min_length=1)
    why: str = ""
    options: list[str] = Field(default_factory=list, max_length=6)


class Reading(Camel):
    name: str = ""
    is_product: bool = True
    meaning: str = ""
    confident: bool = False
    questions: list[Question] = Field(default_factory=list, max_length=6)


def _answer(reading: Reading, needs_review: bool, sells: str = "unknown", ai_failed: bool = False) -> dict:
    return {**reading.model_dump(by_alias=True), "needsReview": needs_review, "sells": sells, "aiFailed": ai_failed}


def understand(store, be, llm, knowledge_dir: str, keyword: str, secondary: list[str]) -> dict:
    thing = thing_named(keyword)
    if notes := notes_for(store, keyword):
        return _answer(Reading(name=notes[0]["name"], meaning=notes[0]["meaning"], confident=True), False,
                       confirmed_sells(notes, keyword) or "unknown")
    if store.is_clear_keyword(keyword):
        return _answer(Reading(name=thing, confident=True), False)
    profile = product_profile(be, {"focus_keyword": keyword, "secondary": secondary}, store)
    sells = "yes" if profile["listed"] else "unknown"
    knowledge = "\n\n".join(doc["text"] for doc in load_knowledge(knowledge_dir, [keyword, *secondary]))
    packet = "\n\n".join([
        tagged("tu_khoa", keyword),
        tagged("danh_muc_san_pham", profile["text"][:PROFILE_CHARS] or "(không đọc được)"),
        tagged("tai_lieu_noi_bo", knowledge[:KNOWLEDGE_CHARS] or "(không có)"),
        tagged("bai_tren_website", (sense_doc(be, keyword) or {}).get("text", "") or "(không có)"),
    ])
    try:
        reading = llm.json_call("understand", load_prompt("understand"), [], packet, Reading, 2000)
    except LlmError:
        logging.getLogger(__name__).warning("AI không đọc được sản phẩm của từ khóa", exc_info=True)
        # Không có AI thì vẫn phải hỏi về vật không có trong danh mục.
        return _answer(Reading(name=thing), not profile["listed"], sells, ai_failed=True)
    reading.name = reading.name.strip() or thing
    reading.questions = reading.questions[:3]
    needs = reading.is_product and (not reading.confident or bool(reading.questions) or profile["listed"] is False)
    if not needs:
        store.mark_clear_keyword(keyword)
    return _answer(reading, needs, sells)

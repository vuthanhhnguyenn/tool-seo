"""Một từ khóa, nhiều bài: AI chọn các góc khác nhau, mỗi góc thành một bài viết trọn từ dàn ý tới bản nháp."""

import threading
from collections.abc import Callable, Iterator
from contextlib import closing

from pydantic import Field

from writer.context import tagged
from writer.errors import ApiError
from writer.llm import Llm
from writer.models import Camel
from writer.prompts import load_prompt
from writer.sse import event

MAX_ARTICLES = 4


class Angle(Camel):
    name: str = Field(min_length=1, max_length=80)
    reader: str = Field(min_length=1, max_length=300)
    promise: str = Field(min_length=1, max_length=400)
    structure: str = Field(min_length=1, max_length=500)
    opening: str = Field(min_length=1, max_length=300)
    avoid: str = Field(default="", max_length=300)


class Angles(Camel):
    angles: list[Angle] = Field(min_length=1, max_length=MAX_ARTICLES)


def plan_angles(llm: Llm, focus: str, secondary: list[str], intent: str, page_type: str, notes: str,
                titles: list[str], count: int, sense: str = "") -> list[Angle]:
    """`count` angles for one keyword, told apart by reader, question and structure."""
    question = "\n".join([
        f"Từ khóa chính: {focus}", f"Từ khóa phụ: {'; '.join(secondary) or '(không có)'}",
        f"Ý định tìm kiếm: {intent}", f"Kiểu trang: {page_type}", f"Ghi chú: {notes or '(không có)'}",
        f"Bài đã có cho từ khóa này: {' | '.join(titles) or '(chưa có)'}", f"Số góc cần: {count}",
        *([f"Cách hiểu từ khóa. {sense}"] if sense else []),
    ])
    angles = llm.json_call("angles", load_prompt("planner", task="angles"), [], tagged("du_lieu", question), Angles, 2500).angles
    different = list({angle.name.casefold(): angle for angle in angles}.values())[:count]
    if len(different) < count:
        raise ApiError(502, "AI_FAILED", "AI chưa đưa đủ góc viết khác nhau, hãy thử lại")
    return different


def angle_note(angle: Angle, others: list[Angle]) -> str:
    lines = [f"Góc riêng của bài này: {angle.name}", f"Viết cho: {angle.reader}", f"Đọc xong người đọc có: {angle.promise}",
             f"Bố cục: {angle.structure}", f"Mở bài: {angle.opening}"]
    if angle.avoid:
        lines.append(f"Không làm: {angle.avoid}")
    if others:
        lines.append("Các bài khác cùng từ khóa đã nhận góc: " + "; ".join(o.name for o in others) + ". Không viết trùng góc và thứ tự mục của các bài đó.")
    return "\n".join(lines)


OUTLINE_NEEDS_USER = "Dàn ý còn lỗi cần bạn xem, sửa xong thì bấm viết bài"


def write_article(outline: Iterator[str] | None, approve: Callable[[], None], draft: Callable[[], Iterator[str]],
                  repair: Callable[[], Iterator[str]] | None = None,
                  planned: Callable[[], dict] | None = None) -> Iterator[str]:
    """Dàn ý (None: đã có), tự duyệt khi không còn lỗi chặn, rồi viết bài.

    `repair` là một lượt AI sửa dàn ý còn lỗi chặn; `planned` cho trang biết các mục sắp viết."""
    failed = False

    def pass_on(events: Iterator[str]) -> Iterator[str]:
        nonlocal failed
        with closing(events):
            for item in events:
                if item.startswith("event: done\n"):
                    continue  # The article is not finished until its draft is.
                failed = item.startswith("event: error\n")
                yield item
                if failed:
                    return

    if outline is not None:
        yield from pass_on(outline)
        if failed:
            return
    try:
        approve()
    except ApiError:
        if repair is None:
            yield event("error", {"message": OUTLINE_NEEDS_USER})
            return
        yield from pass_on(repair())
        if failed:
            return
        try:
            approve()
        except ApiError:
            yield event("error", {"message": OUTLINE_NEEDS_USER})
            return
    if planned:
        yield event("outline", planned())
    yield from draft()


def write_whole(outline: Iterator[str], approve: Callable[[], None], draft: Callable[[], Iterator[str]],
                turn: threading.Semaphore, repair: Callable[[], Iterator[str]] | None = None) -> Iterator[str]:
    """write_article cho các bài cùng loạt: viết lần lượt."""
    yield event("status", {"message": "Đang chờ bài trước viết xong"})
    while not turn.acquire(timeout=5):
        yield event("status", {"message": "Đang chờ bài trước viết xong"})
    try:
        yield from write_article(outline, approve, draft, repair)
    finally:
        turn.release()

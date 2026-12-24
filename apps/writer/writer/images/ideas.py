"""Gợi ý ảnh cho bài: cảnh, alt, chú thích và vị trí. Không tạo ảnh."""

from pydantic import Field

from writer.context import tagged
from writer.llm import Llm
from writer.models import Camel, ImageIdea
from writer.prompts import load_prompt


class ImageList(Camel):
    images: list[ImageIdea] = Field(min_length=3, max_length=6)


def suggest_ideas(llm: Llm, draft: dict, cached: list[str]) -> list[ImageIdea]:
    numbered = ["[-1] Ảnh đại diện đầu bài"] + [
        f"[{idx}] {section['heading']}" for idx, section in enumerate(draft["sections"])
    ]
    lines = [f"Từ khóa chính: {draft['focusKeyword']}", f"Tiêu đề: {draft['title']}",
             "Các mục: " + " | ".join(numbered)]
    got = llm.json_call("images", load_prompt("writer", task="images"), cached,
                        tagged("du_lieu", "\n".join(lines)), ImageList, 1500)
    section_count = len(draft["sections"])
    cover_seen = False
    for i, image in enumerate(got.images):
        image.generated_image_id = None
        image.generated_model = None
        image.reference_url = None
        image.published_url = None
        image.credit = None
        image.pending = None
        idx = image.section_index
        if idx is None:
            idx = -1 if i == 0 and not cover_seen else (min(i - 1, section_count - 1) if section_count > 0 else None)
        if idx == -1:
            if cover_seen:
                idx = 0 if section_count > 0 else None
            else:
                cover_seen = True
        elif idx is not None and not (0 <= idx < section_count):
            idx = None
        image.section_index = idx
        if idx is not None and idx >= 0 and image.placement not in ("top", "bottom"):
            image.placement = "bottom"
        elif idx is None or idx == -1:
            image.placement = None
    return got.images

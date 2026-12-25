"""Tìm ảnh có sẵn cho từng vị trí trong bài. Chỉ đề xuất, người dùng chọn."""

import re
from concurrent.futures import ThreadPoolExecutor
from itertools import chain, zip_longest
from pathlib import PurePosixPath
from urllib.parse import unquote, urlsplit

from pydantic import Field

from writer.be_client import BeClient, BeError
from writer.context import tagged
from writer.llm import Llm
from writer.models import Camel, ImageIdea
from writer.prompts import load_prompt

MAX_SITE = 15
MAX_LISTED = 30
MAX_PICKS = 4
MAX_REFERENCES = 12


class ImageQuery(Camel):
    index: int
    site: str = Field(max_length=100)
    free: list[str] = Field(min_length=1, max_length=2)


class ImageQueries(Camel):
    items: list[ImageQuery]


class ImagePick(Camel):
    index: int
    picks: list[int]


class ImagePicks(Camel):
    items: list[ImagePick]


class ImageCandidate(Camel):
    url: str | None = None
    free_image_id: str | None = None
    preview_url: str
    title: str
    source: str
    creator: str = ""
    license: str = ""
    source_url: str | None = None

    @property
    def key(self) -> str | None:
        return self.url or self.free_image_id


class WebReference(Camel):
    """Ảnh trên mạng chưa rõ quyền dùng, chỉ để xem."""
    url: str
    preview_url: str
    title: str
    domain: str
    page_url: str


class ImageSlot(Camel):
    index: int
    shot: str
    candidates: list[ImageCandidate]
    references: list[WebReference] = Field(default_factory=list)


class SourceProblem(Camel):
    source: str
    reason: str


class FoundImages(Camel):
    slots: list[ImageSlot]
    unavailable: list[SourceProblem]


def find_images(llm: Llm, be: BeClient, draft: dict, images: list[ImageIdea], wanted: list[int]) -> FoundImages:
    places = "\n".join(f"[{i}] {_place(draft, images[i])}. Cảnh cần: {images[i].shot}" for i in wanted)
    about = f"Từ khóa chính: {draft['focusKeyword']}\nTiêu đề: {draft['title']}\nCác vị trí:\n{places}"
    queries = llm.json_call("image-queries", load_prompt("image-finder", task="image-queries"), [],
                            tagged("bai_viet", about), ImageQueries, 1500)
    asked = {item.index: item for item in queries.items if item.index in wanted}

    site, free, web, unavailable = _search(be, list(asked.values()))
    listed: dict[int, list[ImageCandidate]] = {}
    for index, item in asked.items():
        # The website's own pictures first, then the two library searches in turn.
        libraries = chain.from_iterable(zip_longest(*(free.get(q.strip(), []) for q in item.free)))
        found = [*site.get(item.site.strip(), [])[:MAX_SITE], *filter(None, libraries)]
        listed[index] = list({image.key: image for image in found}.values())[:MAX_LISTED]

    picks: dict[int, list[int]] = {}
    if any(listed.values()):
        choices = "\n\n".join(
            f"Vị trí [{index}] {images[index].shot}\n" + "\n".join(
                f"{n}. ({c.source}) {c.title[:160] or 'không có mô tả'}" for n, c in enumerate(found))
            for index, found in listed.items() if found)
        answer = llm.json_call("image-pick", load_prompt("image-finder", task="image-pick"), [],
                               f"{tagged('bai_viet', about)}\n\n{tagged('anh_tim_duoc', choices)}", ImagePicks, 1500)
        picks = {item.index: item.picks for item in answer.items}

    used: set[str | None] = set()
    slots = []
    for index in wanted:
        found = listed.get(index, [])
        chosen = [found[n] for n in dict.fromkeys(picks.get(index, [])) if 0 <= n < len(found)][:MAX_PICKS]
        # The first one is what "use all" takes, so a picture already first elsewhere moves back.
        chosen.sort(key=lambda image: image.key in used)
        if chosen:
            used.add(chosen[0].key)
        slots.append(ImageSlot(index=index, shot=images[index].shot, candidates=chosen,
                               references=_references(asked.get(index), web)))
    return FoundImages(slots=slots, unavailable=unavailable)


def _file_words(url: str) -> str:
    """Google gives the page's title to every picture on it; only the file name tells them apart."""
    return re.sub(r"[-_\s]+", " ", unquote(PurePosixPath(urlsplit(url).path).stem)).strip()


def _references(item: ImageQuery | None, web: dict[str, list[WebReference]]) -> list[WebReference]:
    if item is None:
        return []
    mixed = chain.from_iterable(zip_longest(*(web.get(q, []) for q in _web_queries(item))))
    return list({image.url: image for image in filter(None, mixed)}.values())[:MAX_REFERENCES]


def _web_queries(item: ImageQuery) -> list[str]:
    """Tiếng Việt cho hàng trong nước, tiếng Anh cho phần còn lại của mạng."""
    return [q.strip() for q in (item.site, item.free[0]) if len(q.strip()) > 1]


def _place(draft: dict, image: ImageIdea) -> str:
    index = image.section_index
    if index is not None and 0 <= index < len(draft["sections"]):
        return f"Mục \"{draft['sections'][index]['heading']}\""
    return "Ảnh đầu bài" if index == -1 else "Chưa xếp mục"


def _search(be: BeClient, asked: list[ImageQuery]) -> tuple[dict, dict, dict, list[SourceProblem]]:
    """Every search once; a source that fails is reported and the others still count."""
    problems: dict[str, str] = {}

    def site(q: str) -> list[ImageCandidate]:
        try:
            return [ImageCandidate(url=i["url"], preview_url=i["previewUrl"], source="Website Hupuna",
                                   title=" - ".join(filter(None, (i["alt"] or i["name"], i["product"]))),
                                   source_url=i["pageUrl"]) for i in be.site_images(q)]
        except BeError as error:
            # Google still knows the website's pictures when the website refuses this server.
            try:
                return [ImageCandidate(url=i["url"], preview_url=i["previewUrl"], source="Website Hupuna",
                                       title=f"{_file_words(i['url'])} - {i['title']}", source_url=i["pageUrl"])
                        for i in be.web_images(q, "site")]
            except BeError:
                problems["Website Hupuna"] = str(error)
                return []

    def everywhere(q: str) -> list[WebReference]:
        try:
            return [WebReference.model_validate(i) for i in be.web_images(q)]
        except BeError as error:
            problems["Google"] = str(error)
            return []

    def library(q: str) -> list[ImageCandidate]:
        try:
            answer = be.free_images(q)
        except BeError as error:
            problems["Kho ảnh miễn phí"] = str(error)
            return []
        problems.update({p["source"]: p["reason"] for p in answer.get("unavailable", [])})
        return [ImageCandidate(free_image_id=i["id"], preview_url=i["previewUrl"], source=i["source"],
                               title=", ".join(filter(None, (i["title"], *i["tags"]))), creator=i["creator"],
                               license=i["license"], source_url=i["sourceUrl"]) for i in answer["items"]]

    site_qs = list({item.site.strip() for item in asked if len(item.site.strip()) > 1})
    free_qs = list({q.strip() for item in asked for q in item.free if len(q.strip()) > 1})
    web_qs = list({q for item in asked for q in _web_queries(item)})
    with ThreadPoolExecutor(6) as pool:
        searches = [(qs, pool.map(ask, qs)) for ask, qs in ((site, site_qs), (library, free_qs), (everywhere, web_qs))]
        results = [dict(zip(qs, answers)) for qs, answers in searches]
    return *results, [SourceProblem(source=name, reason=reason) for name, reason in problems.items()]

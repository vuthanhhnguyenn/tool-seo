"""The same JSON as packages/shared/src/writing.schema.ts and rules.schema.ts."""

import re
from typing import Annotated, ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_serializer, model_validator
from urllib.parse import urlparse
from pydantic.alias_generators import to_camel

Intent = Literal["informational", "commercial", "transactional", "navigational"]
PageType = Literal["blog", "product", "rewrite"]
IntentLayout = Literal["blocks", "mixed"]
MAX_INTENTS = 3
ArticleStatus = Literal["new", "outline_review", "writing", "draft", "approved"]

WRITING_EVENTS = ("status", "section_start", "delta", "section_end", "report", "proposal", "refined", "done", "error")


class Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    # Fields that zod declares optional (not nullable): left out when empty.
    omit_when_none: ClassVar[tuple[str, ...]] = ()
    # Legacy inputs the other side no longer wants in a save: removed from every dump.
    drop_always: ClassVar[tuple[str, ...]] = ()

    @model_serializer(mode="wrap")
    def _drop_empty_optionals(self, handler):
        data = handler(self)
        for name in self.omit_when_none:
            for key in (name, to_camel(name)):
                if key in data and data[key] is None:
                    del data[key]
        for name in self.drop_always:
            for key in (name, to_camel(name)):
                data.pop(key, None)
        return data


class FindingTargetContext(Camel):
    before: str
    after: str

    @model_validator(mode="after")
    def _context_is_bounded_in_utf16(self):
        if any(len(value.encode("utf-16-le", "surrogatepass")) // 2 > 64 for value in (self.before, self.after)):
            raise ValueError("Finding target context is limited to 64 UTF-16 code units")
        return self


class FindingTarget(Camel):
    omit_when_none = ("index",)
    field: Literal["title", "h1", "meta", "slug", "intro", "heading", "section", "faqQuestion", "faqAnswer"]
    index: int | None = Field(default=None, ge=0)
    start: int = Field(ge=0)
    end: int = Field(gt=0)
    fingerprint: str = Field(pattern=r"^[a-f0-9]{64}$")
    context: FindingTargetContext

    @model_validator(mode="after")
    def _validate_range_and_index(self):
        indexed = self.field in ("heading", "section", "faqQuestion", "faqAnswer")
        if indexed != (self.index is not None):
            raise ValueError("Finding target index must match its field")
        if self.end <= self.start:
            raise ValueError("Finding target range must have positive length")
        return self


class Finding(Camel):
    omit_when_none = ("quote", "target")
    rule_id: str
    level: Literal["H", "B", "W"]
    quote: str | None = None
    message: str
    target: FindingTarget | None = None


class RuleReport(Camel):
    omit_when_none = ("judged",)
    rule_set_version: str
    passed: bool
    findings: list[Finding]
    judged: bool | None = None


class TopicSnapshotTarget(Camel):
    omit_when_none = ("summary", "purpose", "evidence_id")
    target_id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    url: str = Field(min_length=1)
    kind: Literal["post", "page", "product", "external"]
    summary: str | None = None
    purpose: str | None = None
    evidence_id: str | None = None


class OutlineSection(Camel):
    omit_when_none = ("covers", "differentiator", "format", "intent", "link_targets", "link_target_ids")
    drop_always = ("goal",)
    model_config = ConfigDict(json_schema_extra=lambda schema: schema["required"].append("mustCover"))
    heading: str
    level: Literal[2, 3] = 2

    @field_validator("level", mode="before")
    @classmethod
    def _level_from_tag(cls, value):
        # Some models answer "H2" or "h3" instead of the number.
        if isinstance(value, str) and value.strip().upper() in ("H2", "H3"):
            return int(value.strip()[1])
        return value

    """angle: one sentence — the question this section answers for the reader."""
    angle: str
    # Bản lưu cũ có thể thiếu, nhưng AI thì phải điền: Gemini bỏ qua mọi trường không bắt buộc.
    must_cover: list[str] = Field(default=[], json_schema_extra={
        "minItems": 2, "description": "2 đến 5 ý cụ thể mục này phải nói, kèm số liệu hoặc chi tiết đã đọc được; không để trống"})
    secondary: list[str]
    terms: list[str] = []
    needs_data: list[str] = []
    # Legacy inputs of outlines saved before the angle; accepted, dropped on dump.
    goal: str | None = None
    source_ids: list[str] = Field(default_factory=list)
    link_target_ids: list[str] | None = Field(default=None, max_length=2)
    link_targets: list[TopicSnapshotTarget] | None = Field(default=None, max_length=2)

    @field_validator("source_ids", mode="before")
    @classmethod
    def _legacy_source_ids(cls, value):
        return [] if value is None else value

    @field_validator("link_target_ids", mode="before")
    @classmethod
    def _cap_link_target_ids(cls, value):
        if not isinstance(value, list):
            return value
        seen: list[str] = []
        for item in value:
            if isinstance(item, str) and item.strip() and item not in seen:
                seen.append(item)
                if len(seen) >= 2:
                    break
        return seen
    target_words: int = Field(gt=0)
    covers: list[str] | None = None
    differentiator: bool | None = None
    # Dạng trình bày của mục: đoạn văn (mặc định, bỏ trống), bảng, danh sách hoặc các bước.
    format: Literal["doan", "bang", "danh_sach", "cac_buoc"] | None = None
    # Ý định của riêng mục này; chỉ có khi bài có từ hai ý định.
    intent: Intent | None = None

    @model_validator(mode="before")
    @classmethod
    def _angle_from_goal(cls, data):
        """An old section carries its aim in `goal`; reading it back fills `angle`."""
        if isinstance(data, dict) and data.get("angle") is None and isinstance(data.get("goal"), str):
            return {**data, "angle": data["goal"]}
        return data


# Một số model trả cả khối JSON trong một chuỗi; tên trường không được thành câu hỏi của bài.
_FAQ_JSON = re.compile(r"[{}\[\]]|^\W*\w+\s*:\s*$|^\W*$")
_FAQ_IN_JSON = re.compile(r"question\W+([^?{}]{8,200}\?)")


def _faq_questions(text: str) -> list[str]:
    if not _FAQ_JSON.search(text) or re.match(r"\s*\[CẦN BỔ SUNG", text):
        return [text]
    return [q.strip() for q in _FAQ_IN_JSON.findall(text)]


class Outline(Camel):
    titles: tuple[str, str, str]
    h1: str = ""
    meta: str
    slug: str
    # Models sometimes leave it out; the article's own keyword always replaces it.
    focus_keyword: str = ""
    sections: list[OutlineSection]
    faq: list[str]
    reader: str = ""
    article_goal: str = ""
    entities: list[str] = []

    @field_validator("faq", mode="before")
    @classmethod
    def _coerce_faq_items(cls, value):
        if not isinstance(value, list):
            return value
        out: list = []
        for item in value:
            if isinstance(item, dict):
                q = item.get("question") or item.get("text") or item.get("q")
                if isinstance(q, str) and q.strip():
                    out.append(q.strip())
                    continue
            out += _faq_questions(item) if isinstance(item, str) else [item]
        return out


class RequiredIdea(Camel):
    id: str
    text: str


class UsedKeyword(Camel):
    keyword: str
    url: str


class KeywordItem(Camel):
    keyword: str
    source: Literal["seed", "paa", "suggest", "competitor", "heading", "ai", "user"]
    volume: int | None = None


class KeywordSet(Camel):
    long_tail: list[KeywordItem] = []
    lsi: list[KeywordItem] = []
    semantic: list[KeywordItem] = []


class OutlineBrief(Camel):
    intent: Intent
    intents: list[Intent] = []
    intent_layout: IntentLayout = "blocks"

    @model_validator(mode="before")
    @classmethod
    def _one_intent_when_none_listed(cls, data):
        """A brief saved before several intents has no list: it is its one intent."""
        if isinstance(data, dict) and not data.get("intents") and data.get("intent"):
            return {**data, "intents": [data["intent"]]}
        return data
    page_type: PageType
    required_ideas: list[RequiredIdea] = []
    paa: list[str] = []
    secondary_keywords: list[str] = []
    competitor_word_counts: list[int] = []
    used_focus_keywords: list[UsedKeyword] = []
    locked_headings: list[str] = []
    has_contact_channel: bool = False
    keyword_set: KeywordSet = Field(default_factory=KeywordSet)
    competitor_headings: list[str] = []
    facts: str = ""
    references: list[str] = []


class EvidenceRecord(Camel):
    id: str
    kind: Literal["web", "catalog", "company", "rewrite", "competitor"]
    title: str
    url: str | None = None
    excerpt: str = Field(min_length=1)
    captured_at: str
    source_version: str = Field(pattern=r"^[0-9a-f]{64}$")


class TopicSnapshotSection(Camel):
    section_id: str = Field(min_length=1)
    heading: str = Field(min_length=1)
    level: Literal[2, 3]
    angle: str = ""
    must_cover: list[str] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)
    targets: list[TopicSnapshotTarget] = Field(default_factory=list)
    target_words: int = Field(gt=0)


class TopicSnapshot(Camel):
    snapshot_id: str = Field(pattern=r"^snap_[a-f0-9]{32}$")
    digest: str = Field(pattern=r"^[a-f0-9]{64}$")
    outline_version_id: int | None = None
    focus_keyword: str = Field(min_length=1)
    secondary_keywords: list[str] = Field(default_factory=list)
    questions: list[str] = Field(default_factory=list)
    intent: Intent
    intents: list[Intent] = Field(default_factory=list)
    intent_layout: IntentLayout = "blocks"
    page_type: PageType
    reader: str = ""
    article_goal: str = ""
    decision: str = ""
    titles: tuple[str, str, str]
    chosen_title: Literal[0, 1, 2]
    title: str = Field(min_length=1)
    h1: str = Field(min_length=1)
    meta_description: str = ""
    slug: str = ""
    faq: list[str] = Field(default_factory=list)
    conclusion: str = ""
    limits: dict[str, int]
    source_url: str | None = None
    source_snapshot: dict | None = None
    outline: Outline
    brief: OutlineBrief
    sections: list[TopicSnapshotSection] = Field(min_length=1)
    evidence: list[EvidenceRecord] = Field(default_factory=list)


class OutlineDoc(Camel):
    omit_when_none = ("snapshot", "auto_fixed")
    auto_fixed: dict | None = None
    evidence: list[EvidenceRecord] = Field(default_factory=list)
    outline: Outline
    chosen_title: Literal[0, 1, 2]
    brief: OutlineBrief
    snapshot: TopicSnapshot | None = None


class ArticleSection(Camel):
    heading: str
    level: Literal[2, 3] = 2
    text: str
    source_ids: list[str] = []


class Claim(Camel):
    sentence: str
    source_id: str


class ArticleDraft(Camel):
    title: str = ""
    h1: str = ""
    meta: str = ""
    slug: str = ""
    focus_keyword: str
    secondary: dict[str, list[str]] = {}
    intro: str = ""
    sections: list[ArticleSection]
    claims: list[Claim] = []


class FaqItem(Camel):
    question: str
    answer: str


class DraftLink(Camel):
    """A link picked for the article, kept beside the text: section_index -1 is the intro."""

    omit_when_none = ("section_id", "target_id", "title", "quote", "start", "end", "version_id")

    section_index: int = Field(ge=-1)
    anchor: str = Field(min_length=1)
    url: str = Field(min_length=1)
    kind: Literal["internal", "external"]
    section_id: str | None = Field(default=None, min_length=1)
    target_id: str | None = Field(default=None, min_length=1)
    title: str | None = None
    quote: str | None = None
    start: int | None = Field(default=None, ge=0)
    end: int | None = Field(default=None, gt=0)
    version_id: int | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def _valid_range(self):
        if (self.start is None) != (self.end is None) or (self.start is not None and self.end <= self.start):
            raise ValueError("Vị trí anchor không hợp lệ")
        return self


class DraftDoc(Camel):
    auto_fixed: dict | None = None
    omit_when_none = ("generation_mode", "link_suggestions", "auto_fixed")
    draft: ArticleDraft
    faq: list[FaqItem]
    incomplete: list[int]
    links: list[DraftLink] = Field(default_factory=list)
    generation_mode: Literal["mock"] | None = None
    # Link suggestions made right after writing; valid only for the version they name.
    link_suggestions: dict | None = None


class Skip(Camel):
    omit_when_none = ("target", "draft_version_id")
    rule_id: str
    quote: str | None
    target: FindingTarget | None = None
    draft_version_id: int | None = None
    reason: str = Field(min_length=5)


class ImageCredit(Camel):
    """Where an openly licensed picture comes from; shown under it wherever the article goes."""
    id: str
    title: str
    creator: str
    license: str
    license_url: str
    source_url: str


class ImageVersion(Camel):
    """A picture this place had before, kept so the person can go back to it."""
    omit_when_none = ("generated_model", "reference_url", "published_url", "published_width", "published_height", "credit", "change")
    generated_image_id: str
    generated_model: str | None = None
    reference_url: str | None = None
    published_url: str | None = None
    published_width: int | None = None
    published_height: int | None = None
    credit: ImageCredit | None = None
    change: str | None = None


class ImageIdea(Camel):
    omit_when_none = ("caption", "filename", "section_index", "placement", "generated_image_id", "generated_model", "reference_url", "references", "published_url", "published_width", "published_height", "credit", "pending", "change", "versions")
    shot: str
    alt: str
    caption: str | None = None
    filename: str | None = None
    section_index: int | None = None
    placement: Literal["top", "bottom"] | None = None
    generated_image_id: str | None = None
    generated_model: str | None = None
    reference_url: str | None = None
    published_url: str | None = None
    # Pixels of the file at published_url, so a page keeps the place free while it loads.
    published_width: int | None = None
    published_height: int | None = None
    credit: ImageCredit | None = None
    # Made by AI and not yet accepted by a person: left out of the article until then.
    pending: bool | None = None
    # What the person asked to change to get this picture, in their own words.
    change: str | None = None
    # Newest first.
    versions: list[ImageVersion] | None = None
    selected: bool = True


class SimilarTitle(Camel):
    title: str
    url: str


class WritingStyle(Camel):
    tone: Literal["tu_van", "chuyen_gia", "than_thien", "thuyet_phuc"] = "tu_van"
    tone_note: str = Field(default="", max_length=300)
    h2_count: int | None = Field(default=None, ge=1, le=8)
    allow_h3: bool = True
    target_words: int = Field(default=1200, ge=500, le=4000)
    # "auto": theo từ khóa, xem templates.py.
    frame: str = Field(default="auto", pattern=r"^[a-z0-9_-]{1,80}$")
    # Off: the outline plans no links.
    add_links: bool = True


class ArticleCreate(Camel):
    idea_link_urls: list[str] | None = Field(default=None, max_length=7)
    focus_keyword: str = Field(min_length=1)
    secondary_keywords: list[str] = Field(default=[], max_length=30)
    questions: list[str] = Field(default=[], max_length=10)
    group_id: int
    intent: Intent = "commercial"
    """intents: 1 to 3 search intents, the first is the main one (and becomes `intent`)."""
    intents: list[Intent] | None = None
    intent_layout: IntentLayout = "blocks"
    page_type: PageType = "blog"
    source_url: str | None = None
    research_mode: bool = False
    notes: str = ""
    """facts: "Thông tin của Hupuna cho bài này", the only source for level-3 facts."""
    facts: str = Field(default="", max_length=2000)
    competitor_run_id: int | None = None
    style: WritingStyle = WritingStyle()

    @model_validator(mode="after")
    def _intents_are_one_to_three_distinct(self):
        if self.intents is None:
            return self
        if not 1 <= len(self.intents) <= MAX_INTENTS:
            raise ValueError(f"Chọn từ 1 đến {MAX_INTENTS} ý định tìm kiếm")
        if len(set(self.intents)) != len(self.intents):
            raise ValueError("Mỗi ý định tìm kiếm chỉ chọn một lần")
        self.intent = self.intents[0]
        return self

    @model_validator(mode="after")
    def _rewrite_source_required(self):
        if self.page_type == "rewrite":
            parsed = urlparse(self.source_url or "")
            if parsed.scheme not in ("http", "https") or not parsed.netloc:
                raise ValueError("Bài viết lại cần link http/https hợp lệ")
        return self


class ArticleSeries(Camel):
    """The body of POST /writing/articles/series: one form, several articles with different angles."""
    article: ArticleCreate
    count: int = Field(ge=2, le=4)


class ArticleMany(Camel):
    """The body of POST /writing/articles/many: one form per keyword, each written whole."""
    articles: list[ArticleCreate] = Field(min_length=1, max_length=10)


class ArticleFacts(Camel):
    """The body of PUT /writing/articles/{id}/facts."""
    facts: str = Field(max_length=2000)
    competitor_run_id: int | None = None


class ArticleKeyword(Camel):
    """The body of PUT /writing/articles/{id}/keyword."""
    focus_keyword: str = Field(min_length=1, max_length=500)


class ArticleProducts(Camel):
    """The body of PUT /writing/articles/{id}/products: null = the tool chooses, a list = exactly these."""
    product_ids: list[Annotated[int, Field(gt=0, strict=True)]] | None = Field(max_length=20)

    @model_validator(mode="after")
    def _distinct(self):
        if self.product_ids is not None and len(set(self.product_ids)) != len(self.product_ids):
            raise ValueError("Sản phẩm bị chọn trùng")
        return self


class ProductBrief(Camel):
    id: int
    name: str
    price: str | None = None
    synced_at: str | None = None


class ArticleProductList(Camel):
    """What the writer will give the AI for this article right now."""
    auto: bool
    items: list[ProductBrief]
    # The saved choice as stored, including ids no longer in the catalog; None while the tool chooses.
    stored_ids: list[int] | None = None


class ArticleTypeBody(Camel):
    """The body of PUT /writing/articles/{id}/type: the kind of article and the research flag, changeable after creation."""
    page_type: PageType
    research_mode: bool
    source_url: str | None = None

    @model_validator(mode="after")
    def _rewrite_source_required(self):
        if self.page_type == "rewrite":
            parsed = urlparse(self.source_url or "")
            if parsed.scheme not in ("http", "https") or not parsed.netloc:
                raise ValueError("Bài viết lại cần link http/https hợp lệ")
        return self


class ArticleSummary(Camel):
    id: int
    page_type: PageType
    focus_keyword: str
    status: ArticleStatus
    title: str | None
    updated_at: str
    # Parts of the draft that nobody has written yet.
    missing_parts: int = 0
    run_error: str | None = None


class VersionSummary(Camel):
    id: int
    kind: Literal["outline", "draft"]
    author: Literal["ai", "user"]
    note: str
    created_by: str
    created_at: str


class ArticleDetail(Camel):
    omit_when_none = ("research", "variant_group_id", "run_error")
    id: int
    # Why the last AI job stopped; empty once a job ends well.
    run_error: str | None = None
    focus_keyword: str
    secondary_keywords: list[str]
    questions: list[str]
    group_id: int
    variant_group_id: str | None = None
    intent: Intent
    intents: list[Intent]
    intent_layout: IntentLayout
    page_type: PageType
    source_url: str | None = None
    source: dict | None = None
    research_mode: bool = False
    research: dict | None = None
    notes: str
    facts: str = ""
    competitor_run_id: int | None = None
    product_ids: list[int] | None = None
    style: WritingStyle
    status: ArticleStatus
    outline: OutlineDoc | None
    outline_report: RuleReport | None
    outline_version_id: int | None
    draft: DraftDoc | None
    draft_report: RuleReport | None
    draft_version_id: int | None
    approved_version_id: int | None
    skips: list[Skip]
    images: list[ImageIdea]
    similar_titles: list[SimilarTitle]


class ArticleImport(ArticleCreate):
    """A finished article written outside the writing flow, saved as a draft to edit and approve here."""

    draft: DraftDoc
    titles: list[str] = Field(default_factory=list, max_length=3)
    # Pictures the text asks for; made and chosen later in the article's picture step.
    images: list[ImageIdea] = Field(default_factory=list, max_length=6)


class OutlineAiEdit(Camel):
    instruction: str = Field(min_length=1, max_length=1000)
    section_index: int | None


CHAT_TURN_LIMIT = 8000


class OutlineChatTurn(Camel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1)

    @field_validator("content")
    @classmethod
    def _shorten(cls, value: str) -> str:
        """A long answer never blocks the next message: its start and its end carry the proposal and the question."""
        if len(value) <= CHAT_TURN_LIMIT:
            return value
        half = CHAT_TURN_LIMIT // 2
        return f"{value[:half]}\n[…]\n{value[-half:]}"


class AiModelSelection(Camel):
    provider_id: str = Field(min_length=1, max_length=80)
    model: str = Field(min_length=1, max_length=160)


class GenerateOptions(Camel):
    ai_model: AiModelSelection | None = None
    # Whole article only: keep the finished parts and write the missing ones.
    resume: bool = False


# Base64, checked again by the API; same limit as CLAUDE_IMAGE_BYTES in packages/shared.
ChatImages = list[Annotated[str, Field(min_length=1, max_length=819_200)]]


class OutlineChatRequest(Camel):
    message: str = Field(min_length=1, max_length=1500)
    history: list[OutlineChatTurn] = Field(default_factory=list, max_length=20)
    section_index: int | None = None
    ai_model: AiModelSelection | None = None
    images: ChatImages = Field(default_factory=list, max_length=5)


class SectionPatch(Camel):
    index: int = Field(ge=0)
    section: OutlineSection

    @field_validator("section", mode="before")
    @classmethod
    def _clean_single_section_links(cls, value):
        if isinstance(value, dict):
            item = dict(value)
            item.pop("linkTargets", None)
            item.pop("linkTargetIds", None)
            return item
        return value


class OutlinePatch(Camel):
    titles: tuple[str, str, str] | None = None
    h1: str | None = None
    meta: str | None = None
    slug: str | None = None
    section_updates: list[SectionPatch] | None = None
    sections: list[OutlineSection] | None = None
    faq: list[str] | None = None

    @field_validator("sections", mode="before")
    @classmethod
    def _clean_section_links(cls, value):
        if not isinstance(value, list):
            return value
        cleaned = []
        for sec in value:
            if isinstance(sec, dict):
                item = dict(sec)
                item.pop("linkTargets", None)
                item.pop("linkTargetIds", None)
                cleaned.append(item)
            else:
                cleaned.append(sec)
        return cleaned


class OutlineChatModelOutput(Camel):
    reply: str = ""
    patch: OutlinePatch | None = None


class DraftSectionPatch(Camel):
    index: int = Field(ge=0)
    heading: str | None = None
    text: str = Field(min_length=1)


class DraftPatch(Camel):
    title: str | None = None
    h1: str | None = None
    meta: str | None = None
    slug: str | None = None
    intro: str | None = None
    section_updates: list[DraftSectionPatch] | None = None
    faq: list[FaqItem] | None = None


class DraftChatRequest(Camel):
    message: str = Field(min_length=1, max_length=1500)
    history: list[OutlineChatTurn] = Field(default_factory=list, max_length=20)
    target: str | None = None
    ai_model: AiModelSelection | None = None
    images: ChatImages = Field(default_factory=list, max_length=5)


class DraftChatModelOutput(Camel):
    reply: str = ""
    patch: DraftPatch | None = None


class DraftEditRange(Camel):
    version_id: int = Field(gt=0, strict=True)
    start: int = Field(ge=0, strict=True)
    end: int = Field(gt=0, strict=True)
    text_hash: str = Field(min_length=64, max_length=64, pattern=r"^[0-9a-fA-F]+$")

    @model_validator(mode="after")
    def _nonempty(self):
        if self.end <= self.start:
            raise ValueError("Vùng chọn phải có nội dung")
        return self


class DraftAiEdit(Camel):
    omit_when_none = ("range", "placeholder")
    placeholder: str | None = Field(default=None, min_length=1)
    section_index: int = Field(ge=-1)
    selection: str | None = Field(min_length=1)
    range: DraftEditRange | None = None
    action: Literal["shorter", "longer", "simpler", "natural", "custom", "fill"]
    instruction: str | None

    @model_validator(mode="after")
    def _custom_needs_instruction(self):
        if "range" in self.model_fields_set and (self.range is None or self.selection is None):
            raise ValueError("Cần vùng chọn và đoạn được chọn")
        if self.action in ("custom", "fill") and not (self.instruction or "").strip():
            raise ValueError("Nhập yêu cầu cho AI")
        if self.action == "fill" and (not self.selection or len(self.instruction or "") > 500):
            raise ValueError("Chọn câu cần điền và nhập tối đa 500 ký tự")
        if self.placeholder is not None and (self.action != "fill" or self.placeholder not in (self.selection or "")):
            raise ValueError("Chỗ trống phải nằm trong câu được chọn")
        return self


class ReviewEdit(Camel):
    """One whole-article review edit proposed by the model."""
    section_index: int
    quote: str
    replacement: str
    reason: str
    kind: Literal["lap_y", "lac_de", "dai_dong", "mau_thuan", "loi_chan", "thieu_y", "giong_van"]


class ReviewEdits(Camel):
    """The answer of POST writing/articles/{id}/draft/review."""
    edits: list[ReviewEdit] = Field(max_length=20)
    remove_faq: list[str] = Field(default_factory=list, max_length=20)


class ClosingLink(Camel):
    title: str
    url: str
    # Pages of standards bodies, governments and universities pass link value; other sources are nofollow.
    official: bool = False


class ArticleClosing(Camel):
    """What stands under the FAQ, made from the sources that were read, not written by the AI."""

    sources: list[ClosingLink]


class InboundLink(Camel):
    """Một bài cũ trên website nên trỏ về bài mới, và chữ gợi ý để gắn link."""

    title: str
    url: str
    anchor: str


class ClusterArticle(Camel):
    id: int
    keyword: str
    approved: bool


class ExportPackage(Camel):
    title: str
    h1: str = ""
    meta: str
    slug: str
    focus_keyword: str
    secondary_keywords: list[str]
    html: str
    faq: list[FaqItem]
    faq_html: str
    faq_schema: str = ""
    sources_html: str = ""
    images: list[ImageIdea]
    inbound: list[InboundLink] = []
    cluster: list[ClusterArticle] = []

"""The same JSON as packages/shared/src/writing.schema.ts and rules.schema.ts."""

from typing import ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, model_serializer, model_validator
from pydantic.alias_generators import to_camel

Intent = Literal["informational", "commercial", "transactional", "navigational"]
PageType = Literal["blog", "product"]
ArticleStatus = Literal["new", "outline_review", "writing", "draft", "approved"]

WRITING_EVENTS = ("status", "section_start", "delta", "section_end", "report", "proposal", "done", "error")


class Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    # Fields that zod declares optional (not nullable): left out when empty.
    omit_when_none: ClassVar[tuple[str, ...]] = ()

    @model_serializer(mode="wrap")
    def _drop_empty_optionals(self, handler):
        data = handler(self)
        for name in self.omit_when_none:
            for key in (name, to_camel(name)):
                if key in data and data[key] is None:
                    del data[key]
        return data


class Finding(Camel):
    omit_when_none = ("quote",)
    rule_id: str
    level: Literal["H", "B", "W"]
    quote: str | None = None
    message: str


class RuleReport(Camel):
    omit_when_none = ("judged",)
    rule_set_version: str
    passed: bool
    findings: list[Finding]
    judged: bool | None = None


class OutlineSection(Camel):
    omit_when_none = ("covers", "differentiator")
    heading: str
    level: Literal[2, 3]
    goal: str
    secondary: list[str]
    source_ids: list[str]
    target_words: int = Field(gt=0)
    covers: list[str] | None = None
    differentiator: bool | None = None


class Outline(Camel):
    titles: tuple[str, str, str]
    meta: str
    slug: str
    focus_keyword: str
    sections: list[OutlineSection]
    faq: list[str]


class RequiredIdea(Camel):
    id: str
    text: str


class UsedKeyword(Camel):
    keyword: str
    url: str


class OutlineBrief(Camel):
    intent: Intent
    page_type: PageType
    required_ideas: list[RequiredIdea] = []
    paa: list[str] = []
    secondary_keywords: list[str] = []
    competitor_word_counts: list[int] = []
    used_focus_keywords: list[UsedKeyword] = []
    locked_headings: list[str] = []
    has_contact_channel: bool = False


class OutlineDoc(Camel):
    outline: Outline
    chosen_title: Literal[0, 1, 2]
    brief: OutlineBrief


class ArticleSection(Camel):
    heading: str
    level: Literal[2, 3]
    text: str
    source_ids: list[str] = []


class Claim(Camel):
    sentence: str
    source_id: str


class ArticleDraft(Camel):
    title: str = ""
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


class DraftDoc(Camel):
    draft: ArticleDraft
    faq: list[FaqItem]
    incomplete: list[int]


class Skip(Camel):
    rule_id: str
    quote: str | None
    reason: str = Field(min_length=5)


class ImageIdea(Camel):
    shot: str
    alt: str


class SimilarTitle(Camel):
    title: str
    url: str


class WritingStyle(Camel):
    tone: Literal["tu_van", "chuyen_gia", "than_thien", "thuyet_phuc"] = "tu_van"
    tone_note: str = Field(default="", max_length=300)
    h2_count: int | None = Field(default=None, ge=4, le=8)
    allow_h3: bool = True
    target_words: int = Field(default=1200, ge=500, le=3000)


class ArticleCreate(Camel):
    focus_keyword: str = Field(min_length=1)
    secondary_keywords: list[str] = Field(default=[], max_length=30)
    questions: list[str] = Field(default=[], max_length=10)
    group_id: int
    intent: Intent = "commercial"
    page_type: PageType = "blog"
    notes: str = ""
    style: WritingStyle = WritingStyle()


class ArticleSummary(Camel):
    id: int
    focus_keyword: str
    status: ArticleStatus
    title: str | None
    updated_at: str


class VersionSummary(Camel):
    id: int
    kind: Literal["outline", "draft"]
    author: Literal["ai", "user"]
    note: str
    created_by: str
    created_at: str


class ArticleDetail(Camel):
    id: int
    focus_keyword: str
    secondary_keywords: list[str]
    questions: list[str]
    group_id: int
    intent: Intent
    page_type: PageType
    notes: str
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


class OutlineAiEdit(Camel):
    instruction: str = Field(min_length=1, max_length=1000)
    section_index: int | None


class DraftAiEdit(Camel):
    section_index: int = Field(ge=-1)
    selection: str | None
    action: Literal["shorter", "longer", "simpler", "natural", "custom"]
    instruction: str | None

    @model_validator(mode="after")
    def _custom_needs_instruction(self):
        if self.action == "custom" and not (self.instruction or "").strip():
            raise ValueError("Nhập yêu cầu cho AI")
        return self


class ExportPackage(Camel):
    title: str
    meta: str
    slug: str
    focus_keyword: str
    secondary_keywords: list[str]
    html: str
    faq: list[FaqItem]
    faq_html: str
    images: list[ImageIdea]

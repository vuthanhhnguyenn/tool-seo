import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from writer.models import ArticleCreate, ArticleDetail, DraftAiEdit, OutlineSection

FIXTURE = Path(__file__).resolve().parents[3] / "packages" / "shared" / "fixtures" / "writing-detail.json"


def test_fixture_round_trips_with_default_evidence_fields():
    raw = json.loads(FIXTURE.read_text(encoding="utf-8"))
    detail = ArticleDetail.model_validate(raw)
    raw["outline"].setdefault("evidence", [])
    raw["outline"]["outline"].setdefault("h1", "")
    for section in raw["outline"]["outline"]["sections"]:
        section.setdefault("sourceIds", [])
    for image in raw["images"]:
        image.setdefault("selected", True)
    assert detail.model_dump(by_alias=True, mode="json") == raw


def test_old_outline_section_gets_angle_from_goal():
    s = OutlineSection.model_validate(
        {"heading": "Chọn thùng", "level": 2, "goal": "giúp chọn", "secondary": [], "sourceIds": ["SP-1"], "targetWords": 200}
    )
    assert (s.angle, s.must_cover, s.terms, s.needs_data) == ("giúp chọn", [], [], [])
    dumped = s.model_dump(by_alias=True)
    assert dumped["angle"] == "giúp chọn" and "goal" not in dumped
    assert dumped["sourceIds"] == ["SP-1"]


def test_custom_edit_needs_an_instruction():
    with pytest.raises(ValidationError):
        DraftAiEdit(sectionIndex=0, selection=None, action="custom", instruction=None)
    DraftAiEdit(sectionIndex=-1, selection=None, action="shorter", instruction=None)


def test_draft_ai_edit_range_round_trip():
    legacy = {"sectionIndex": -1, "selection": " áo ", "action": "natural", "instruction": None}
    ranged = {**legacy, "range": {"versionId": 3, "start": 5, "end": 9, "textHash": "a" * 64}}
    for payload in (legacy, ranged, {**legacy, "selection": None}):
        assert DraftAiEdit.model_validate(payload).model_dump(by_alias=True) == payload
    for invalid in (
        {**ranged, "selection": None},
        {**legacy, "range": None},
        {**ranged, "range": {**ranged["range"], "textHash": "invalid"}},
        {**ranged, "range": {**ranged["range"], "start": "5"}},
    ):
        with pytest.raises(ValidationError):
            DraftAiEdit.model_validate(invalid)


def test_new_article_defaults():
    a = ArticleCreate(focusKeyword="a", groupId=1)
    assert (a.intent, a.page_type, a.research_mode, a.secondary_keywords) == ("commercial", "blog", False, [])


def test_research_mode_is_separate_from_page_type():
    a = ArticleCreate(focusKeyword="a", groupId=1, pageType="product", researchMode=True)
    assert (a.page_type, a.research_mode) == ("product", True)


def test_new_article_limits():
    with pytest.raises(ValidationError):
        ArticleCreate(focusKeyword="", groupId=1)
    with pytest.raises(ValidationError):
        ArticleCreate(focusKeyword="a", groupId=1, secondaryKeywords=["x"] * 31)


def test_old_brief_reads_its_one_intent():
    from writer.models import OutlineBrief
    old = OutlineBrief.model_validate({"intent": "informational", "pageType": "blog"})
    assert (old.intents, old.intent_layout) == (["informational"], "blocks")
    both = OutlineBrief.model_validate({"intent": "commercial", "intents": ["commercial", "transactional"],
                                        "intentLayout": "mixed", "pageType": "blog"})
    assert both.model_dump(by_alias=True)["intents"] == ["commercial", "transactional"]


def test_outline_section_intent_is_kept_only_when_set():
    base = {"heading": "Đặt mua", "level": 2, "angle": "a", "secondary": [], "targetWords": 200}
    assert OutlineSection.model_validate(base | {"intent": "transactional"}).model_dump(by_alias=True)["intent"] == "transactional"
    assert "intent" not in OutlineSection.model_validate(base).model_dump(by_alias=True)

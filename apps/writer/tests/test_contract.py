import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from writer.models import ArticleCreate, ArticleDetail, DraftAiEdit, OutlineSection

FIXTURE = Path(__file__).resolve().parents[3] / "packages" / "shared" / "fixtures" / "writing-detail.json"


def test_fixture_round_trips_without_losing_or_adding_fields():
    raw = json.loads(FIXTURE.read_text(encoding="utf-8"))
    detail = ArticleDetail.model_validate(raw)
    assert detail.model_dump(by_alias=True, mode="json") == raw


def test_old_outline_section_gets_angle_from_goal():
    s = OutlineSection.model_validate(
        {"heading": "Chọn thùng", "level": 2, "goal": "giúp chọn", "secondary": [], "sourceIds": ["SP-1"], "targetWords": 200}
    )
    assert (s.angle, s.must_cover, s.terms, s.needs_data) == ("giúp chọn", [], [], [])
    dumped = s.model_dump(by_alias=True)
    assert dumped["angle"] == "giúp chọn" and "goal" not in dumped and "sourceIds" not in dumped


def test_custom_edit_needs_an_instruction():
    with pytest.raises(ValidationError):
        DraftAiEdit(sectionIndex=0, selection=None, action="custom", instruction=None)
    DraftAiEdit(sectionIndex=-1, selection=None, action="shorter", instruction=None)


def test_new_article_defaults():
    a = ArticleCreate(focusKeyword="a", groupId=1)
    assert (a.intent, a.page_type, a.secondary_keywords) == ("commercial", "blog", [])


def test_new_article_limits():
    with pytest.raises(ValidationError):
        ArticleCreate(focusKeyword="", groupId=1)
    with pytest.raises(ValidationError):
        ArticleCreate(focusKeyword="a", groupId=1, secondaryKeywords=["x"] * 31)

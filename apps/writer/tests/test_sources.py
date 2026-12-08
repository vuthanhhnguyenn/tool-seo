from writer.models import OutlineBrief
from writer.sources import build_brief, build_sources


def product(i, description="mô tả", attributes=()):
    return {"id": i, "name": f"Hộp {i}", "description": description, "attributes": list(attributes)}


def test_product_text_has_name_attributes_and_plain_description():
    [source] = build_sources(
        [product(1, "<p>Thùng &amp; hộp</p>\n<b>bền</b>", [{"name": "Màu sắc", "values": ["Nâu", "Trắng"]}])], {}
    )
    assert source == {"id": "SP-1", "text": "Hộp 1\nMàu sắc: Nâu, Trắng\nThùng & hộp bền", "internal": True}


def test_description_is_cut_and_only_forty_products_are_used():
    sources = build_sources([product(i, "x" * 900) for i in range(41, 0, -1)], {})
    assert [s["id"] for s in sources][:2] == ["SP-1", "SP-2"] and len(sources) == 40
    assert sources[0]["text"].endswith("x" * 600) and not sources[0]["text"].endswith("x" * 601)


def test_company_source_needs_a_brand():
    assert build_sources([], {"brand": "", "contact": "0900"}) == []
    [c] = build_sources([], {"brand": "Hupuna", "contact": "0900"})
    assert c == {"id": "CTY", "text": "Thương hiệu: Hupuna\nLiên hệ: 0900", "internal": True}
    assert build_sources([], {"brand": "Hupuna", "contact": ""})[0]["text"] == "Thương hiệu: Hupuna"


ARTICLE = {"intent": "commercial", "page_type": "blog", "questions": ["giá?"], "secondary": ["hộp"]}


def test_brief_matches_the_rule_contract():
    brief = build_brief(ARTICLE, {"contact": ""}, [{"keyword": "k", "url": "u"}], ["Heading"])
    parsed = OutlineBrief.model_validate(brief)
    # The v2 brief carries the keyword set and the article's own facts; build_brief fills them empty for now.
    assert parsed.model_dump(by_alias=True, mode="json") == brief | {
        "keywordSet": {"longTail": [], "lsi": [], "semantic": []}, "competitorHeadings": [], "facts": "",
    }
    assert (brief["paa"], brief["lockedHeadings"], brief["hasContactChannel"]) == (["giá?"], ["Heading"], False)
    assert build_brief(ARTICLE, {"contact": "0900"}, [], [])["hasContactChannel"] is True

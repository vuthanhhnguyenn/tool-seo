from writer.evaluation import assess


def snapshot(text="Chiều dài sản phẩm là 20 cm.", competitor_texts=None):
    if competitor_texts is None:
        competitor_texts = [{"text": "Nội dung đối chiếu."}]
    return {
        "snapshotId": "snapshot-1",
        "outlineVersionId": 3,
        "sections": [
            {"sectionId": "measurements", "mustCover": [], "evidenceIds": ["size"]},
        ],
        "evidence": [
            {
                "id": "size",
                "kind": "catalog",
                "title": "Quy cách sản phẩm",
                "url": "https://hupuna.com/product",
                "excerpt": text,
                "capturedAt": "2026-12-13T00:00:00Z",
                "sourceVersion": "a" * 64,
            },
        ],
        "competitorTexts": competitor_texts,
    }


def doc(text="Chiều dài sản phẩm là 20 cm."):
    return {
        "draft": {
            "title": "Kích thước sản phẩm",
            "h1": "Kích thước sản phẩm",
            "meta": "Thông tin về kích thước sản phẩm.",
            "slug": "kich-thuoc-san-pham",
            "focusKeyword": "kích thước sản phẩm",
            "intro": "Tìm hiểu quy cách sản phẩm.",
            "sections": [
                {
                    "sectionId": "measurements",
                    "heading": "Kích thước",
                    "text": text,
                    "sourceIds": ["size"],
                },
            ],
            "claims": [],
        },
        "faq": [],
        "incomplete": [],
    }


def report(findings=None, passed=True):
    return {
        "ruleSetVersion": "rules-v1",
        "passed": passed,
        "findings": findings or [],
    }


def test_changed_measurement_is_a_confirmed_contradiction():
    result = assess(doc("Chiều dài sản phẩm là 20 mm."), snapshot(), report())

    assert result["eligible"] is False
    assert any(reason["code"] == "fact_contradiction" for reason in result["reasons"])
    assert result["reasons"][0]["sectionId"] == "measurements"


def test_equivalent_measurement_conversion_is_not_a_contradiction():
    result = assess(doc("Chiều dài sản phẩm là 200 mm."), snapshot(), report())

    assert result["eligible"] is True
    assert not any(reason["code"] == "fact_contradiction" for reason in result["reasons"])


def test_reversed_negation_is_a_confirmed_contradiction():
    source = "Thùng carton không phù hợp với hàng ẩm."
    changed = "Thùng carton phù hợp với hàng ẩm."
    result = assess(doc(changed), snapshot(source), report())

    assert result["eligible"] is False
    assert any(reason["code"] == "negation_contradiction" for reason in result["reasons"])


def test_reversed_can_claim_is_a_confirmed_contradiction():
    source = "Sản phẩm không thể chịu lực."
    changed = "Sản phẩm có thể chịu lực."
    result = assess(doc(changed), snapshot(source), report())

    assert result["eligible"] is False
    assert any(reason["code"] == "negation_contradiction" for reason in result["reasons"])


def test_new_measurement_is_unverifiable_not_a_confirmed_contradiction():
    result = assess(doc("Sản phẩm chịu tải trọng 20 kg."), snapshot("Sản phẩm có nhiều ứng dụng."), report())

    assert result["eligible"] is False
    codes = {reason["code"] for reason in result["reasons"]}
    assert "unverifiable_fact" in codes
    assert "fact_contradiction" not in codes


def test_supported_technical_measurement_stays_eligible_for_manual_review():
    result = assess(doc(), snapshot(), report())

    assert result["eligible"] is True
    assert result["checks"] == 1
    assert any(reason["code"] == "technical_fact_review" for reason in result["reasons"])


def test_meta_warning_does_not_block_recommendation():
    warning = {"ruleId": "WR-03", "level": "W", "message": "Meta cần xem lại", "quote": "Meta cũ"}
    result = assess(doc("Chiều dài sản phẩm."), snapshot(), report([warning]))

    assert result["eligible"] is True
    assert result["checks"] == 1


def test_unresolved_blocking_rule_makes_article_ineligible():
    finding = {"ruleId": "WR-60", "level": "H", "message": "Thiếu căn cứ", "quote": "Giá sản phẩm"}
    result = assess(doc(), snapshot(), report([finding], passed=False))

    assert result["eligible"] is False
    assert any(reason.get("ruleId") == "WR-60" for reason in result["reasons"])


def test_incomplete_draft_cannot_be_recommended():
    incomplete = doc()
    incomplete["incomplete"] = [0]

    assert assess(incomplete, snapshot(), report())["eligible"] is False


def test_unmatched_required_idea_in_its_section_blocks_recommendation():
    frozen = snapshot()
    frozen["sections"][0]["mustCover"] = ["khổ rộng"]

    result = assess(doc(), frozen, report())

    assert result["eligible"] is False
    assert any(reason["code"] == "required_idea_unverified" for reason in result["reasons"])


def test_missing_competitor_text_is_reported_as_not_compared():
    result = assess(doc(), snapshot(competitor_texts=[]), report())

    assert result["eligible"] is True
    assert any(reason["code"] == "competitor_not_compared" for reason in result["reasons"])


def test_exact_repeated_paragraphs_are_counted_for_ranking():
    article = doc("Thông tin sản phẩm.")
    article["draft"]["sections"].append(
        {"sectionId": "details", "heading": "Chi tiết", "text": "  THÔNG TIN   sản phẩm. ", "sourceIds": []}
    )
    frozen = snapshot("Thông tin sản phẩm.")
    frozen["sections"].append({"sectionId": "details", "mustCover": [], "evidenceIds": []})

    assert assess(article, frozen, report())["repeats"] == 1


def test_evidence_is_not_reused_by_array_index_for_an_unknown_section_id():
    article = doc()
    article["draft"]["sections"][0]["sectionId"] = "unknown-section"

    result = assess(article, snapshot(), report())

    assert result["eligible"] is False
    codes = {reason["code"] for reason in result["reasons"]}
    assert "unverifiable_fact" in codes
    assert "technical_fact_review" not in codes

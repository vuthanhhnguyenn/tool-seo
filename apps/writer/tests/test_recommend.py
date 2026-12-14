from writer.evaluation import recommend


def test_no_rows_or_no_eligible_rows_returns_none():
    assert recommend([]) is None
    assert recommend([{"articleId": 1, "eligible": False, "checks": 0, "repeats": 0, "voiceOrder": 0}]) is None


def test_ineligible_version_is_skipped():
    unsafe = {"articleId": 11, "eligible": False, "checks": 0, "repeats": 0, "voiceOrder": 0}
    safe = {"articleId": 12, "eligible": True, "checks": 1, "repeats": 0, "voiceOrder": 1}

    assert recommend([unsafe, safe]) == safe["articleId"]


def test_eligible_versions_sort_by_checks_then_repeats_then_voice_order():
    rows = [
        {"articleId": 1, "eligible": True, "checks": 1, "repeats": 0, "voiceOrder": 0},
        {"articleId": 2, "eligible": True, "checks": 0, "repeats": 5, "voiceOrder": 3},
        {"articleId": 3, "eligible": True, "checks": 0, "repeats": 1, "voiceOrder": 3},
        {"articleId": 4, "eligible": True, "checks": 0, "repeats": 1, "voiceOrder": 1},
    ]

    assert recommend(rows) == 4

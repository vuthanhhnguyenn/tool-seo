from writer.citations import parse_markers, strip_markers_for_display


def test_markers_become_claims_only_for_allowed_ids():
    text, claims = parse_markers("Hộp dày 3 lớp ⟦SP-1⟧. Giao nhanh ⟦SP-9⟧.", {"SP-1"})
    assert text == "Hộp dày 3 lớp. Giao nhanh."
    assert claims == [{"sentence": "Hộp dày 3 lớp.", "sourceId": "SP-1"}]


def test_marker_written_after_the_full_stop_belongs_to_that_sentence():
    text, claims = parse_markers("Có 2 cỡ. ⟦SP-1⟧ Chọn theo đồ.", {"SP-1"})
    assert text == "Có 2 cỡ. Chọn theo đồ."
    assert claims == [{"sentence": "Có 2 cỡ.", "sourceId": "SP-1"}]


def test_two_markers_on_one_sentence_and_paragraphs_are_kept():
    text, claims = parse_markers("Mở đầu.\n\n- Dày 5 lớp ⟦SP-1⟧ ⟦SP-2⟧.", {"SP-1", "SP-2"})
    assert text == "Mở đầu.\n\n- Dày 5 lớp."
    assert [c["sourceId"] for c in claims] == ["SP-1", "SP-2"]
    assert {c["sentence"] for c in claims} == {"- Dày 5 lớp."}


def test_malformed_markers_never_become_claims():
    assert parse_markers("Hộp ⟦SP-1", {"SP-1"}) == ("Hộp", [])
    assert parse_markers("Hộp ⟦SP-1.", {"SP-1"}) == ("Hộp.", [])
    assert parse_markers("Hộp SP-1⟧ bền.", {"SP-1"}) == ("Hộp SP-1 bền.", [])
    assert parse_markers("Hộp [SP-1].", {"SP-1"}) == ("Hộp [SP-1].", [])


def test_numbers_with_decimal_points_stay_in_one_sentence():
    _, claims = parse_markers("Dày 0.5 mm ⟦SP-1⟧.", {"SP-1"})
    assert claims[0]["sentence"] == "Dày 0.5 mm."


def test_display_text_hides_every_marker():
    assert strip_markers_for_display("A ⟦SP-1⟧. B ⟦x⟧.") == "A. B."

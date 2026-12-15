from writer.models import ReviewEdit
from writer.parts import Part
from writer.refine import apply_edits


def edit(section, quote, replacement, kind="lap_y"):
    return ReviewEdit(
        section_index=section, quote=quote, replacement=replacement, reason="lặp ý", kind=kind
    )


def test_deleting_a_repeated_sentence_is_applied():
    parts = [Part(0, "Màng PE dày 20 micron.", True), Part(1, "Băng keo trong. Màng PE dày 20 micron.", True)]
    parts, applied = apply_edits(parts, [edit(1, "Màng PE dày 20 micron.", "")])
    assert parts[0].text == "Màng PE dày 20 micron."
    assert parts[1].text == "Băng keo trong."
    assert len(applied) == 1


def test_a_quote_that_is_not_in_the_section_is_skipped():
    parts = [Part(0, "Màng PE dày 20 micron.", True)]
    parts, applied = apply_edits(parts, [edit(0, "Băng keo dính tốt.", "")])
    assert parts[0].text == "Màng PE dày 20 micron."
    assert applied == []


def test_a_replacement_that_adds_a_new_number_is_rejected():
    parts = [Part(0, "Hộp carton 3 lớp. Màng dày 20 micron.", True)]
    parts, applied = apply_edits(
        parts,
        [
            edit(0, "Màng dày 20 micron.", "Màng dày 25 micron."),
            edit(0, "Màng dày 20 micron.", "Màng dày 20 micron, mỏng hơn."),
        ],
    )
    assert parts[0].text == "Hộp carton 3 lớp. Màng dày 20 micron, mỏng hơn."
    assert len(applied) == 1


def test_a_replacement_that_adds_a_promise_is_rejected():
    parts = [Part(0, "Băng keo dính chắc.", True)]
    parts, applied = apply_edits(
        parts, [edit(0, "Băng keo dính chắc.", "Chúng tôi cam kết bảo hành: băng keo dính chắc.")]
    )
    assert parts[0].text == "Băng keo dính chắc."
    assert applied == []


def test_removing_a_placeholder_is_rejected():
    parts = [Part(0, "Giá hộp: [CẦN BỔ SUNG: giá].", True)]
    parts, applied = apply_edits(parts, [edit(0, "[CẦN BỔ SUNG: giá]", "Giá hộp tham khảo.")])
    assert parts[0].text == "Giá hộp: [CẦN BỔ SUNG: giá]."
    assert applied == []


def test_automatic_refine_does_not_insert_new_ideas():
    parts = [Part(0, "Màng PE dày 20 micron. Giá tham khảo.", True)]
    parts, applied = apply_edits(
        parts, [edit(0, "Màng PE dày 20 micron.", "Cụ thể, màng dày 20 micron.", kind="thieu_y")]
    )
    assert parts[0].text == "Màng PE dày 20 micron. Giá tham khảo."
    assert applied == []


def test_edits_apply_in_order_and_later_edits_see_earlier_ones():
    parts = [Part(0, "Câu một lặp ý. Câu hai lạc đề.", True)]
    edits = [edit(0, "Câu một lặp ý.", "Câu gọn."), edit(0, "Câu gọn. Câu hai lạc đề.", "Câu gọn.")]
    parts, applied = apply_edits(parts, edits)
    assert parts[0].text == "Câu gọn."
    assert len(applied) == 2


def test_edit_that_drops_the_last_keyword_is_skipped():
    from writer.models import ReviewEdit
    from writer.draft_service import Part
    parts = [Part(index=0, text="Màng PE quấn pallet giữ hàng. Câu thừa.", complete=True)]
    cut = ReviewEdit(sectionIndex=0, quote="Màng PE quấn pallet giữ hàng.", replacement="Màng PE giữ hàng.", reason="x", kind="dai_dong")
    done, applied = apply_edits(parts, [cut], keep=("màng pe quấn pallet",))
    assert applied == [] and done[0].text.startswith("Màng PE quấn pallet")
    done, applied = apply_edits(parts, [cut])
    assert len(applied) == 1


def test_a_voice_edit_drops_a_dangling_clause():
    parts = [Part(0, "Chọn túi dày, giúp quà chắc hơn.", True)]
    parts, applied = apply_edits(parts, [edit(0, "Chọn túi dày, giúp quà chắc hơn.", "Chọn túi dày.", kind="giong_van")])
    assert parts[0].text == "Chọn túi dày." and len(applied) == 1

def test_only_flagged_measurement_can_be_replaced_by_a_placeholder():
    quote = "Bóng khí có đường kính 60 cm."
    proposal = edit(0, quote, "Đường kính bóng khí là [CẦN BỔ SUNG: đường kính bóng khí].", "giong_van")
    original = [Part(0, quote)]
    assert not apply_edits(original, [proposal])[1]
    assert apply_edits(original, [proposal], invalid_measurements=(quote,))[1]

def test_fill_cannot_replace_a_different_placeholder_in_the_same_row():
    from writer.refine import safe_fill

    target = "| [CẦN BỔ SUNG: giá] | [CẦN BỔ SUNG: số lượng] |"
    wrong = "| [CẦN BỔ SUNG: giá] | 500 cái |"
    assert not safe_fill(target, wrong, "500 cái", "[CẦN BỔ SUNG: giá]")

def test_fill_preserves_measurements_already_in_the_sentence():
    from writer.refine import safe_fill

    target = "Hộp dày 3 lớp, giá [CẦN BỔ SUNG: giá]."
    assert not safe_fill(target, "Giá 10.000đ.", "10.000đ")
    assert safe_fill(target, "Hộp dày 3 lớp, giá 10.000đ.", "10.000đ")

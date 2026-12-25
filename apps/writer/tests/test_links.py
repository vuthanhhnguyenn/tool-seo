from writer.links import (
    FORBIDDEN_ANCHORS, LinkPick, Target, apply_links, check_picks, deterministic_picks, live_links, same_topic,
)
from writer.models import DraftLink

INTRO = -1
PARTS = {
    INTRO: "Hộp carton dùng để đóng hàng. Chọn hộp carton nắp gài khi cần đóng nhanh.",
    0: "Sóng B và sóng E được dùng nhiều. Hộp carton 5 lớp chịu lực tốt hơn hộp 3 lớp.",
    1: "Báo giá theo kích thước. Gửi ba số đo dài rộng cao để được báo giá hộp carton.",
}
TARGETS = [
    Target(id="product:7", title="Hộp carton nắp gài", url="https://x.vn/sp/nap-gai/", kind="product"),
    Target(id="post:0", title="Hộp carton 5 lớp", url="https://x.vn/5-lop/", kind="post"),
    Target(id="post:1", title="Báo giá hộp carton", url="https://x.vn/bao-gia/", kind="page"),
    Target(id="ext:0", title="Tiêu chuẩn bao bì", url="https://tcvn.gov.vn/bao-bi/", kind="external"),
]


def pick(idx, anchor, target):
    return LinkPick(section_index=idx, anchor=anchor, target_id=target, reason="vì sao")


def ids(result):
    return [p.target_id for p, _ in result]


def test_budget_includes_existing_links():
    existing = [
        DraftLink(section_index=index + 2, anchor="đã chọn", url=f"https://x.vn/{index}", kind=kind)
        for index, kind in enumerate(["internal"] * 4 + ["external"] * 2)
    ]
    out = check_picks([
        pick(0, "Hộp carton 5 lớp", "post:0"),
        pick(1, "ba số đo", "post:1"),
        pick(1, "Báo giá theo kích thước", "ext:0"),
    ], PARTS, TARGETS, existing)
    assert ids(out) == ["post:0"]


def test_pick_must_use_a_target_assigned_to_its_section():
    out = check_picks(
        [pick(0, "Hộp carton 5 lớp", "post:0")],
        PARTS,
        TARGETS,
        targets_by_section={0: [], 1: [TARGETS[1]]},
    )
    assert out == []


def test_utf16_anchor_range_and_exact_repeated_occurrence():
    text = "😀 Hộp carton 5 lớp. Hộp carton 5 lớp."
    second = text.rfind("Hộp carton 5 lớp")
    link = {
        "sectionIndex": 0,
        "anchor": "Hộp carton 5 lớp",
        "url": "https://x.vn/5-lop/",
        "kind": "internal",
        "start": len(text[:second].encode("utf-16-le")) // 2,
        "end": len(text[:second + len("Hộp carton 5 lớp")].encode("utf-16-le")) // 2,
        "quote": "Hộp carton 5 lớp.",
    }
    kept = live_links({0: text}, [link])
    assert len(kept) == 1 and kept[0]["start"] == link["start"]
    assert apply_links(text, kept) == "😀 Hộp carton 5 lớp. [Hộp carton 5 lớp](https://x.vn/5-lop/)."


def test_legacy_repeated_anchor_without_a_position_is_not_exported():
    link = {"sectionIndex": 0, "anchor": "Hộp carton", "url": "https://x.vn/a/", "kind": "internal"}
    assert live_links({0: "Hộp carton. Dùng Hộp carton."}, [link]) == []


def test_repeated_anchor_is_not_automatically_placed():
    out = check_picks([pick(0, "hộp carton", "post:0")],
                      {0: "Chọn hộp carton. Dùng hộp carton."}, TARGETS)
    assert out == []


def test_keeps_a_valid_pick_and_returns_its_target():
    out = check_picks([pick(0, "Hộp carton 5 lớp", "post:0")], PARTS, TARGETS)
    assert [(p.anchor, t.url) for p, t in out] == [("Hộp carton 5 lớp", "https://x.vn/5-lop/")]


def test_drops_unknown_target_missing_anchor_and_bad_section():
    out = check_picks(
        [
            pick(0, "Hộp carton 5 lớp", "post:99"),
            pick(0, "không có trong bài", "post:0"),
            pick(9, "Hộp carton 5 lớp", "post:0"),
        ],
        PARTS,
        TARGETS,
    )
    assert out == []


def test_drops_generic_and_too_short_or_long_anchors():
    parts = {0: "Bấm tại đây để xem. Xem thêm tại đây ngay. Hộp. Một hai ba bốn năm sáu bảy tám chín."}
    out = check_picks(
        [
            pick(0, "tại đây", "post:0"),
            pick(0, "Hộp", "post:0"),
            pick(0, "Một hai ba bốn năm sáu bảy tám chín", "post:0"),
        ],
        parts,
        TARGETS,
    )
    assert out == [] and "tại đây" in FORBIDDEN_ANCHORS


def test_each_url_once_even_against_existing_links():
    existing = [DraftLink(section_index=1, anchor="ba số đo dài rộng cao", url="https://x.vn/5-lop/", kind="internal")]
    out = check_picks(
        [pick(0, "Hộp carton 5 lớp", "post:0"), pick(1, "báo giá hộp carton", "post:1")],
        PARTS,
        TARGETS,
        existing,
    )
    assert ids(out) == ["post:1"]
    again = check_picks(
        [pick(0, "Hộp carton 5 lớp", "post:0"), pick(1, "báo giá hộp carton", "post:0")],
        PARTS,
        TARGETS,
    )
    assert ids(again) == ["post:0"]


def test_at_most_two_links_per_section():
    parts = {0: "Hộp carton nắp gài rất tiện. Hộp carton 5 lớp chắc hơn. Báo giá hộp carton theo kích thước."}
    out = check_picks(
        [pick(0, "Hộp carton nắp gài", "product:7"), pick(0, "Hộp carton 5 lớp", "post:0"), pick(0, "Báo giá hộp carton", "post:1")],
        parts,
        TARGETS,
    )
    assert ids(out) == ["product:7", "post:0"]


def test_not_in_the_first_sentence_of_the_intro():
    out = check_picks(
        [pick(INTRO, "Hộp carton dùng", "product:7"), pick(INTRO, "hộp carton nắp gài", "product:7")],
        PARTS,
        TARGETS,
    )
    assert [p.anchor for p, _ in out] == ["hộp carton nắp gài"]


def test_overlapping_anchors_in_one_section_keep_the_first():
    out = check_picks(
        [pick(0, "Hộp carton 5 lớp", "post:0"), pick(0, "carton 5 lớp chịu", "post:1")],
        PARTS,
        TARGETS,
    )
    assert ids(out) == ["post:0"]


def test_caps_internal_and_external_separately():
    parts = {i: f"Mở đầu mục {i}. Hộp carton nắp gài cho mục {i} và tiêu chuẩn bao bì mục {i}." for i in range(3)}
    picks = [
        pick(0, "Hộp carton nắp gài", "product:7"),
        pick(1, "Hộp carton nắp gài", "post:0"),
        pick(0, "tiêu chuẩn bao bì", "ext:0"),
    ]
    out = check_picks(picks, parts, TARGETS, max_internal=1, max_external=1)
    assert ids(out) == ["product:7", "ext:0"]
    none = check_picks(picks, parts, TARGETS, max_internal=5, max_external=0)
    assert "ext:0" not in ids(none)


def test_live_links_drops_a_link_whose_anchor_changed():
    links = [
        {"sectionIndex": 0, "anchor": "Hộp carton 5 lớp", "url": "https://x.vn/5-lop/", "kind": "internal"},
        {"sectionIndex": 0, "anchor": "đã bị sửa", "url": "https://x.vn/b/", "kind": "internal"},
        {"sectionIndex": INTRO, "anchor": "hộp carton nắp gài", "url": "https://x.vn/c/", "kind": "internal"},
    ]
    assert [l["url"] for l in live_links(PARTS, links)] == ["https://x.vn/5-lop/", "https://x.vn/c/"]


def test_apply_links_wraps_only_the_first_occurrence():
    text = "Hộp carton chắc. Hộp carton rẻ."
    links = [{"sectionIndex": 0, "anchor": "Hộp carton", "url": "https://x.vn/a/", "kind": "internal"}]
    assert apply_links(text, links) == "[Hộp carton](https://x.vn/a/) chắc. Hộp carton rẻ."


def test_apply_links_does_not_nest_inside_an_existing_link():
    text = "Xem [hộp carton nắp gài](https://x.vn/z/) và hộp carton nắp gài khác."
    links = [{"sectionIndex": 0, "anchor": "hộp carton nắp gài", "url": "https://x.vn/a/", "kind": "internal"}]
    assert apply_links(text, links) == "Xem [hộp carton nắp gài](https://x.vn/z/) và [hộp carton nắp gài](https://x.vn/a/) khác."


def test_apply_links_encodes_brackets_and_spaces_in_the_url():
    links = [{"sectionIndex": 0, "anchor": "hộp carton", "url": "https://x.vn/a (b)/", "kind": "internal"}]
    assert apply_links("Mua hộp carton ngay.", links) == "Mua [hộp carton](https://x.vn/a%20%28b%29/) ngay."


def test_apply_links_puts_two_links_in_one_section_and_skips_a_missing_anchor():
    links = [
        {"sectionIndex": 0, "anchor": "Sóng B", "url": "https://x.vn/1/", "kind": "internal"},
        {"sectionIndex": 0, "anchor": "hộp 3 lớp", "url": "https://x.vn/2/", "kind": "internal"},
        {"sectionIndex": 0, "anchor": "không có", "url": "https://x.vn/3/", "kind": "internal"},
    ]
    out = apply_links(PARTS[0], links)
    assert "[Sóng B](https://x.vn/1/)" in out and "[hộp 3 lớp](https://x.vn/2/)" in out and "x.vn/3" not in out


def test_a_page_sharing_one_word_with_the_keyword_is_off_topic():
    assert not same_topic("In hộp giấy đựng bóng đèn giá rẻ", ["chich bong commision"])
    assert not same_topic("Quy cách đóng gói sầu riêng đạt tiêu chuẩn", ["tiêu chuẩn FEFCO"])
    assert same_topic("Các tiêu chuẩn thùng carton xuất khẩu", ["tiêu chuẩn FEFCO", "tiêu chuẩn thùng carton"])
    assert same_topic("Màng PE là gì?", ["màng PE quấn pallet"])
    assert not same_topic("Hướng dẫn cách làm túi giấy có quai", ["túi khí chèn hàng", "túi khí chèn hàng giấy kraft"])
    assert same_topic("Hộp carton sóng là gì?", ["hộp carton đựng giày"])
    assert not same_topic("Giấy cuộn carton và ứng dụng", ["hộp carton đựng giày"])


def test_the_whole_page_name_is_the_anchor():
    pages = [Target(id="1", title="Giấy tổ ong và bóng khí – Nên chọn loại nào?", url="https://h/1", kind="post"),
             Target(id="2", title="In hộp giấy đựng bóng đèn giá rẻ, thiết kế theo yêu cầu", url="https://h/2", kind="post")]
    picks = deterministic_picks({0: "Đọc bài Giấy tổ ong và bóng khí.", 1: "Bài liên quan: In hộp giấy đựng bóng đèn giá rẻ."},
                                {0: [pages[0]], 1: [pages[1]]})
    assert {p.anchor for p in picks} == {"Giấy tổ ong và bóng khí", "In hộp giấy đựng bóng đèn giá rẻ"}


def test_words_of_every_title_do_not_make_a_shared_topic():
    keywords = ["phần mềm gộp zalo", "IV. Bảng so sánh các phần mềm quản lý Zalo phổ biến hiện nay", "Các bước nối Zalo cá nhân"]
    for title in ("Các loại máy in phổ biến hiện nay", "Gợi ý các loại giấy trong in ấn được sử dụng phổ biến", "Các loại tem nhãn phổ biến"):
        assert not same_topic(title, keywords)

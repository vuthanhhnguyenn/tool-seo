"""Bộ từ khóa của bài (đặc tả §6.2): lọc long-tail, LSI và ngữ nghĩa lấy từ nghiên cứu đối thủ."""

from writer.keywords import build_keyword_set


def article(questions=(), **extra):
    return {"focus_keyword": "thùng carton", "secondary": [], "questions": list(questions)} | extra


def test_long_tail_filters():
    a = article(questions=["Thùng carton 5 lớp?"])
    report = {"domainKeywords": [
        {"keyword": "thùng carton 5 lớp giá bao nhiêu", "searchVolume": 90},
        {"keyword": "hộp giấy đựng quà", "searchVolume": 300},  # 4 từ nhưng không chứa từ của từ khóa chính
    ]}
    suggestions = [
        "thùng carton đựng đồ gia dụng",  # 5 từ, chứa từ khóa chính
        "keo dán",  # 2 từ, không phải câu hỏi, không chứa từ khóa chính
        "Thùng carton 5 lớp",  # trùng không dấu với câu PAA phía trên
    ]

    got = build_keyword_set(a, report, suggestions, None)["longTail"]

    # Xếp theo lượt tìm rồi theo số nguồn; trùng bỏ sau khi bỏ dấu.
    assert [k["keyword"] for k in got] == [
        "thùng carton 5 lớp giá bao nhiêu",
        "Thùng carton 5 lớp?",
        "thùng carton đựng đồ gia dụng",
    ]
    assert (got[0]["source"], got[0]["volume"]) == ("competitor", 90)
    assert (got[1]["source"], got[1]["volume"]) == ("paa", None)
    assert got[2]["source"] == "suggest"


def test_long_tail_takes_questions_and_caps_at_15():
    # "Giá thùng carton" chỉ 3 từ nhưng là câu hỏi cụ thể.
    a = article(questions=["Giá thùng carton", "Thùng carton"])
    got = build_keyword_set(a, None, [], None)["longTail"]
    assert [k["keyword"] for k in got] == ["Giá thùng carton"]

    many = article(questions=[f"Thùng carton loại {i} dùng cho đồ nặng có bền không" for i in range(18)])
    got = build_keyword_set(many, None, [], None)["longTail"]
    assert len(got) == 15


def test_only_selected_lsi_and_semantic_are_used():
    pack = {"items": [
        {"term": "sóng B", "kind": "lsi", "selected": True},
        {"term": "sóng A", "kind": "lsi", "selected": False},
        {"term": "định lượng giấy", "kind": "semantic", "selected": True},
        {"term": "thùng 3 lớp", "kind": "semantic", "selected": False},
        {"term": "sóng C", "kind": "lsi", "selected": True},
    ]}
    got = build_keyword_set(article(), None, [], pack)
    assert [k["keyword"] for k in got["lsi"]] == ["sóng B", "sóng C"]
    assert [k["keyword"] for k in got["semantic"]] == ["định lượng giấy"]
    assert all(k == {"keyword": k["keyword"], "source": "competitor", "volume": None}
               for k in got["lsi"] + got["semantic"])

    # Tối đa 20 cụm LSI và 18 cụm ngữ nghĩa.
    many = {"items": [
        *[{"term": f"cụm lsi {i}", "kind": "lsi", "selected": True} for i in range(25)],
        *[{"term": f"thực thể {i}", "kind": "semantic", "selected": True} for i in range(20)],
    ]}
    got = build_keyword_set(article(), None, [], many)
    assert len(got["lsi"]) == 20 and len(got["semantic"]) == 18


def test_empty_semantic_pack():
    for pack in (None, {"items": []}):
        got = build_keyword_set(article(), None, [], pack)
        assert (got["lsi"], got["semantic"]) == ([], [])


def test_keyword_set_without_suggestions():
    a = article(questions=["Thùng carton 5 lớp có bền không?"])
    got = build_keyword_set(a, None, [], None)
    assert [k["keyword"] for k in got["longTail"]] == ["Thùng carton 5 lớp có bền không?"]
    assert got["longTail"][0] == {"keyword": "Thùng carton 5 lớp có bền không?", "source": "paa", "volume": None}


def test_long_tail_needs_every_product_word():
    def kept(focus, *phrases):
        a = article(focus_keyword=focus)
        return [k["keyword"] for k in build_keyword_set(a, None, list(phrases), None)["longTail"]]

    assert kept(
        "màng pe",
        "giá màng pe quấn pallet",
        "màng co pof bọc thực phẩm",
        "cách chọn màng bọc hàng",
    ) == ["giá màng pe quấn pallet"]
    # Từ chỉ ý định ("giá") không bắt buộc phải có trong cụm.
    assert kept("giá màng pe", "mua màng pe ở đâu") == ["mua màng pe ở đâu"]


def test_headings_competitors_and_run_on_sentences_are_not_long_tail():
    a = article(questions=[
        "Câu hỏi thường gặp về thùng carton",  # heading của trang đối thủ
        "Tổng quan về thùng carton 3 lớp",
        "Thùng carton giá bao nhiêu?",  # câu hỏi thật, giữ
    ])
    suggestions = [
        "thùng carton vietbox giá rẻ",  # tên đối thủ
        "thùng carton " + "rất " * 14 + "bền",  # câu dài lê thê
        "thùng carton chuyển nhà 3 lớp",
    ]
    got = build_keyword_set(a, None, suggestions, None, competitors=["Vietbox"])["longTail"]
    assert sorted(k["keyword"] for k in got) == ["Thùng carton giá bao nhiêu?", "thùng carton chuyển nhà 3 lớp"]

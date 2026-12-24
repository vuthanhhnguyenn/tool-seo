from writer.site_products import match_products


PRODUCTS = [
    {"name": "Khay xốp foam PE", "url": "/khay", "attributes": {"Độ dày": ["2 mm", "5 mm"]}, "description": "x" * 2000},
    {"name": "Tấm xốp foam nguyên liệu", "url": "/tam", "attributes": {}, "description": "tấm"},
    {"name": "Túi giấy", "url": "/tui"},
]


def test_match_products():
    found = match_products(PRODUCTS, ["khay xốp foam"])
    assert [p["name"] for p in found] == ["Khay xốp foam PE", "Tấm xốp foam nguyên liệu"]
    assert match_products(PRODUCTS, ["sản phẩm không có"]) == []
    assert len(match_products(PRODUCTS * 2, ["xốp"], limit=3)) == 3


CATALOG = [
    {"id": 1, "name": "Hộp carton 3 lớp 60x40", "url": "/a", "focusKeyword": "hộp carton đóng hàng"},
    {"id": 2, "name": "Thùng giấy đóng hàng", "url": "/b", "focusKeyword": "thùng carton"},
    {"id": 3, "name": "Băng keo trong", "url": "/c"},
    {"id": 4, "name": "Hộp carton nắp gài", "url": "/d", "focusKeyword": "hộp carton đóng hàng"},
]


def ids(products):
    return [p["id"] for p in products]


def test_focus_keyword_match_comes_before_name_match():
    from writer.site_products import select_products

    # id 2 matches by focus keyword only; ids 1 and 4 match the keyword and the name.
    found = select_products(CATALOG, ["thùng carton"], None)
    assert ids(found)[0] == 2
    assert len(found) == len(set(ids(found)))


def test_two_products_with_one_focus_keyword_are_both_listed_once_by_id():
    from writer.site_products import select_products

    found = ids(select_products(CATALOG, ["hộp carton đóng hàng"], None))
    assert found[:2] == [1, 4]
    assert len(found) == len(set(found))


def test_a_longer_keyword_still_finds_the_product_whose_focus_keyword_it_contains():
    from writer.site_products import select_products

    assert ids(select_products(CATALOG, ["thùng carton 5 lớp giá rẻ"], None))[0] == 2


def test_chosen_ids_are_used_as_given_and_unknown_ids_are_dropped():
    from writer.site_products import select_products

    assert ids(select_products(CATALOG, ["băng keo"], [4, 1])) == [4, 1]
    assert select_products(CATALOG, ["băng keo"], []) == []
    assert ids(select_products(CATALOG, ["băng keo"], [99, 3])) == [3]


def test_without_focus_keywords_only_the_named_product_is_used():
    from writer.site_products import select_products

    assert [p["name"] for p in select_products(PRODUCTS, ["khay xốp foam"], None)] == ["Khay xốp foam PE"]


def test_a_product_that_only_shares_part_of_the_name_is_not_used():
    from writer.site_products import select_products

    products = [
        {"id": 1, "name": "Khay carton đựng gà quay, vịt quay size 25x25x5cm", "focusKeyword": "Khay carton đựng gà"},
        {"id": 2, "name": "Thùng carton đựng tủ lạnh", "focusKeyword": "thùng carton đựng tủ lạnh"},
        {"id": 3, "name": "Khay carton", "focusKeyword": "khay carton"},
        {"id": 4, "name": "Cuộn bóng khí (Màng xốp hơi)", "focusKeyword": "cuộn bóng khí"},
        {"id": 5, "name": "Thùng carton A1"},
    ]
    assert select_products(products, ["khay carton lạnh"], None) == []
    assert ids(select_products(products, ["khay carton đựng thịt nướng"], None)) == [3, 1]
    assert ids(select_products(products, ["xốp nổ bọc hàng dễ vỡ"], None)) == [4]
    assert set(ids(select_products(products, ["cách đo kích thước thùng carton bình dương"], None))) == {2, 5}


def product(**extra):
    return {"id": 1, "name": "Hộp carton 3 lớp", "url": "https://hupuna.com/hop-3-lop/",
            "attributes": [{"name": "Phân loại", "values": ["3 lớp", "5 lớp"]}],
            "shortDescription": "Sóng B", "description": "Khổ | 40x30\nLớp | 3",
            "syncedAt": "2026-12-14T08:00:00.000Z"} | extra


def test_section_lists_only_name_url_and_price_under_a_dated_header():
    from writer.site_products import render_products_section

    text = render_products_section([product(price="12000")])
    assert text.splitlines() == [
        "Sản phẩm trên website Hupuna (đồng bộ ngày 14/12/2026):",
        "- Tên: Hộp carton 3 lớp",
        "  URL: https://hupuna.com/hop-3-lop/",
        "  Giá: 12.000đ",
    ]
    # Site copy must never reach the level-3 facts: it could back a commitment.
    assert "Sóng B" not in text and "40x30" not in text and "Quy cách" not in text


def test_section_has_no_price_line_for_a_product_without_price():
    from writer.site_products import render_products_section

    assert "Giá" not in render_products_section([product()])
    assert render_products_section([]) == ""


def test_each_price_stays_under_its_own_product_name():
    from writer.site_products import render_products_section

    text = render_products_section([
        product(id=1, name="Hộp A", price="1000"),
        product(id=2, name="Hộp B", price="2000"),
    ])
    first, second = text.split("- Tên: Hộp B")
    assert "1.000đ" in first and "2.000đ" not in first
    assert "2.000đ" in second and "1.000đ" not in second


def test_the_reference_doc_has_specs_and_description_but_never_the_price():
    from writer.site_products import render_product_doc

    doc = render_product_doc(product(price="12000"))
    assert doc["name"] == "website: Hộp carton 3 lớp"
    assert doc["text"].splitlines() == [
        "Tên: Hộp carton 3 lớp", "URL: https://hupuna.com/hop-3-lop/", "Quy cách: Phân loại: 3 lớp, 5 lớp",
        "Tóm tắt: Sóng B", "Bảng thông số trên trang sản phẩm (dùng trước mọi tài liệu khác):", "Khổ | 40x30", "Lớp | 3",
    ]
    assert "12" not in doc["text"].split("Mô tả:")[0]


def test_a_long_description_is_cut_at_a_line_and_keeps_the_specs():
    from writer.site_products import PRODUCT_LIMIT, render_product_doc

    rows = "\n".join(f"Dòng bảng {i} | " + "x" * 60 for i in range(300))
    text = render_product_doc(product(description=rows))["text"]
    assert "Quy cách: Phân loại" in text and "Tóm tắt: Sóng B" in text
    assert len(text) <= PRODUCT_LIMIT
    kept = [line for line in text.splitlines() if line.startswith("Dòng bảng")]
    assert kept and all(line.endswith("x" * 60) for line in kept)


def test_selected_products_are_empty_in_research_mode_and_when_the_catalog_fails(be):
    from writer.be_client import BeError
    from writer.site_products import selected_products

    be.products_data = [product()]
    article = {"focus_keyword": "hộp carton 3 lớp", "secondary": [], "product_ids": None, "research_mode": False}
    assert [p["id"] for p in selected_products(be, article)] == [1]
    assert selected_products(be, article | {"research_mode": True}) == []
    be.products_error = BeError("down")
    assert selected_products(be, article) == []

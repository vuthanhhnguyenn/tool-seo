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


def test_without_focus_keywords_it_matches_by_name_as_before():
    from writer.site_products import select_products

    assert select_products(PRODUCTS, ["khay xốp foam"], None) == match_products(PRODUCTS, ["khay xốp foam"])


def product(**extra):
    return {"id": 1, "name": "Hộp carton 3 lớp", "url": "https://hupuna.com/hop-3-lop/",
            "attributes": [{"name": "Phân loại", "values": ["3 lớp", "5 lớp"]}],
            "shortDescription": "Sóng B", "description": "Khổ | 40x30\nLớp | 3",
            "syncedAt": "2026-12-14T08:00:00.000Z"} | extra


def test_section_lists_the_product_with_price_attributes_and_dated_header():
    from writer.site_products import render_products_section

    text = render_products_section([product(price="12000")])
    lines = text.splitlines()
    assert lines[0] == "Sản phẩm trên website Hupuna (đồng bộ ngày 14/12/2026):"
    assert lines[1:7] == [
        "- Tên: Hộp carton 3 lớp",
        "  URL: https://hupuna.com/hop-3-lop/",
        "  Giá: 12.000đ",
        "  Quy cách: Phân loại: 3 lớp, 5 lớp",
        "  Tóm tắt: Sóng B",
        "  Mô tả:",
    ]
    assert "Khổ | 40x30" in text and "Lớp | 3" in text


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


def test_a_long_description_is_cut_at_a_line_and_keeps_the_facts_that_matter():
    from writer.site_products import PRODUCT_LIMIT, SECTION_LIMIT, render_products_section

    rows = "\n".join(f"Dòng bảng {i} | " + "x" * 60 for i in range(300))
    text = render_products_section([product(price="12000", description=rows)])
    assert "Giá: 12.000đ" in text and "Quy cách: Phân loại" in text and "Tóm tắt: Sóng B" in text
    assert len(text) <= PRODUCT_LIMIT + 200
    kept = [line for line in text.splitlines() if line.startswith("    Dòng bảng")]
    assert kept and all(line.endswith("x" * 60) for line in kept)

    many = render_products_section([product(id=i, name=f"Hộp {i}", description=rows) for i in range(10)])
    assert len(many) <= SECTION_LIMIT


def test_selected_products_are_empty_in_research_mode_and_when_the_catalog_fails(be):
    from writer.be_client import BeError
    from writer.site_products import selected_products

    be.products_data = [product()]
    article = {"focus_keyword": "hộp carton 3 lớp", "secondary": [], "product_ids": None, "research_mode": False}
    assert [p["id"] for p in selected_products(be, article)] == [1]
    assert selected_products(be, article | {"research_mode": True}) == []
    be.products_error = BeError("down")
    assert selected_products(be, article) == []

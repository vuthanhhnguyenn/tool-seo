from writer.site_products import match_products, render_product


PRODUCTS = [
    {"name": "Khay xốp foam PE", "url": "/khay", "attributes": {"Độ dày": ["2 mm", "5 mm"]}, "description": "x" * 2000},
    {"name": "Tấm xốp foam nguyên liệu", "url": "/tam", "attributes": {}, "description": "tấm"},
    {"name": "Túi giấy", "url": "/tui"},
]


def test_match_products_and_render():
    found = match_products(PRODUCTS, ["khay xốp foam"])
    assert [p["name"] for p in found] == ["Khay xốp foam PE", "Tấm xốp foam nguyên liệu"]
    assert match_products(PRODUCTS, ["sản phẩm không có"]) == []
    assert len(match_products(PRODUCTS * 2, ["xốp"], limit=3)) == 3
    rendered = render_product(PRODUCTS[0])
    assert rendered["name"] == "website: Khay xốp foam PE"
    assert len(rendered["text"].split("Mô tả: ", 1)[1]) == 1500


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

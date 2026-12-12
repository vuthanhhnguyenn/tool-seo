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

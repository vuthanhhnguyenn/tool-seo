from writer.sources import build_sources


def product(i, description="mô tả", attributes=()):
    return {"id": i, "name": f"Hộp {i}", "description": description, "attributes": list(attributes)}


def test_product_text_has_name_attributes_and_plain_description():
    [entry] = build_sources(
        [product(1, "<p>Thùng &amp; hộp</p>\n<b>bền</b>", [{"name": "Màu sắc", "values": ["Nâu", "Trắng"]}])]
    )
    # Catalog tham khảo: tên để riêng, không còn id để trích dẫn.
    assert entry == {"name": "Hộp 1", "text": "Màu sắc: Nâu, Trắng\nThùng & hộp bền"}


def test_description_is_cut_at_400_and_every_product_is_kept():
    entries = build_sources([product(i, "x" * 900) for i in (2, 1)])
    assert [e["name"] for e in entries] == ["Hộp 2", "Hộp 1"]
    assert entries[0]["text"].endswith("x" * 400) and not entries[0]["text"].endswith("x" * 401)

from writer.sources import build_sources, legacy_sources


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


def test_legacy_sources_keep_ids_for_the_old_routes():
    [first, company] = legacy_sources([product(1)], {"brand": "Hupuna", "contact": "0900"})
    assert first == {"id": "SP-1", "text": "Hộp 1\nmô tả", "internal": True}
    assert company["id"] == "CTY"
    assert company["text"] == "Thương hiệu: Hupuna\nLiên hệ: 0900"
    assert legacy_sources([], {"brand": "", "contact": "0900"}) == []
    # Hạn cũ giữ nguyên: tối đa 40 sản phẩm, mô tả cắt 600 ký tự.
    many = legacy_sources([product(i, "x" * 900) for i in range(1, 43)], {})
    assert len(many) == 40
    assert many[0]["text"].endswith("x" * 600) and not many[0]["text"].endswith("x" * 601)

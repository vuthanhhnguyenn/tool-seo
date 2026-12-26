"""Khung bài theo kiểu bài, phiếu theo loại hàng, và việc người dùng sửa chúng."""

import pytest
from fakes import HEADERS

from writer.style import shape_findings, style_of
from writer.templates import built_in_frames, detect_frame, frame_of, sheets_for, sheets_text


@pytest.mark.parametrize("keyword,page_type,frame", [
    ("mã FEFCO", "blog", "tra_cuu"), ("tiêu chuẩn FEFCO là gì", "blog", "tra_cuu"), ("các loại sóng carton", "blog", "tra_cuu"),
    ("sóng B hay sóng E", "blog", "so_sanh"), ("câu hỏi hay gặp về thùng", "blog", "kien_thuc"),
    ("so sánh các loại băng dính", "blog", "so_sanh"), ("cách đo thùng carton", "blog", "huong_dan"),
    ("thùng đựng nông sản", "blog", "ung_dung"), ("màng PE là gì", "blog", "kien_thuc"), ("in mã vạch lên thùng", "blog", "kien_thuc"),
    ("bảnghiệu", "blog", "kien_thuc"), ("mã FEFCO", "rewrite", "tra_cuu"),
    ("giá thùng carton", "product", "bao_gia"), ("hộp carton giá rẻ", "product", "danh_muc"),
    ("in hộp giấy theo yêu cầu", "product", "dat_san_xuat"), ("hộp carton 20x15x10", "product", "san_pham"),
    ("hộp nắp gài", "product", "danh_muc"), ("mã FEFCO", "product", "danh_muc"),
])
def test_the_frame_follows_the_keyword(keyword, page_type, frame):
    assert detect_frame(keyword, page_type) == frame


def test_every_frame_example_finds_its_own_frame():
    assert {f["id"]: detect_frame(f["example"], f["pageType"]) for f in built_in_frames()} == {f["id"]: f["id"] for f in built_in_frames()}


def article(**more):
    return {"focus_keyword": "màng PE", "page_type": "blog", "style": {}, "notes": ""} | more


def test_the_chosen_frame_wins_until_the_page_type_changes():
    assert frame_of(None, article(style={"frame": "so_sanh"}))["id"] == "so_sanh"
    assert frame_of(None, article(style={"frame": "so_sanh"}, page_type="product"))["id"] == "danh_muc"
    assert frame_of(None, article(style={"frame": "da-xoa"}))["id"] == "kien_thuc"
    assert frame_of(None, article(page_type="product", notes="Dịch vụ sản xuất / gia công theo yêu cầu — tập trung"))["id"] == "dat_san_xuat"


def test_shape_of_a_frame():
    frames = {f["id"]: f for f in built_in_frames()}

    def rules(h3: int, frame: str, words: int = 3000, format: str = "doan") -> list[str]:
        sections = [{"level": level, "targetWords": words // (h3 + 3), "format": format} for level in [2] * 3 + [3] * h3]
        return [f["ruleId"] for f in shape_findings({"sections": sections}, style_of({"targetWords": words}), frames[frame])]

    assert rules(3, "tra_cuu") == ["ST-06"]
    assert rules(12, "tra_cuu") == rules(3, "kien_thuc") == rules(3, "tra_cuu", 1200) == []
    assert rules(3, "so_sanh") == ["ST-07"]
    assert rules(3, "so_sanh", format="bang") == []


@pytest.mark.parametrize("keyword,names", [
    ("thùng carton 5 lớp", ["hop-carton"]), ("thung carton 5 lop", ["hop-carton"]), ("màng PE quấn thùng carton", ["hop-carton", "mang-pe"]),
    ("hộp carton cứng nam châm", ["hop-cung", "hop-carton"]), ("giày thể thao", []), ("tiêu chuẩn FEFCO", []),
])
def test_sheets_match_the_thing_in_the_keyword(keyword, names):
    assert [s["id"] for s in sheets_for(None, keyword)] == names


def test_frames_can_be_edited_restored_and_added(client):
    def frame(key):
        return next((f for f in client.get("/writing/templates", headers=HEADERS).json()["frames"] if f["id"] == key), None)

    original = frame("so_sanh")
    edited = {"id": "so_sanh", "name": "So sánh", "pageType": "product", "body": "1. Phần của tôi viết riêng cho Hupuna."}
    assert client.post("/writing/templates/frames", headers=HEADERS, json=edited).status_code == 200
    assert (frame("so_sanh")["body"], frame("so_sanh")["edited"], frame("so_sanh")["pageType"]) == (edited["body"], True, "blog")
    assert client.delete("/writing/templates/frames/so_sanh", headers=HEADERS).json()["restored"]
    assert frame("so_sanh") == original

    own = {"name": "Tin tức ngành", "pageType": "blog", "body": "1. Chuyện gì vừa xảy ra trong ngành."}
    key = client.post("/writing/templates/frames", headers=HEADERS, json=own).json()["id"]
    assert not frame(key)["builtIn"]
    assert client.post("/writing/templates/frames", headers=HEADERS, json=own).status_code == 409
    client.delete(f"/writing/templates/frames/{key}", headers=HEADERS)
    assert frame(key) is None


def test_a_new_product_sheet_is_used_for_its_keyword(client):
    sheet = {"name": "Dây đai nhựa", "aliases": ["dây đai"], "specs": ["Khổ rộng (mm)"], "mistakes": ["Đai PP khác đai PET"]}
    assert client.post("/writing/templates/sheets", headers=HEADERS, json=sheet).status_code == 200
    found = client.get("/writing/templates/sheets/match", headers=HEADERS, params={"keyword": "dây đai pallet"}).json()["items"]
    assert [item["name"] for item in found] == ["Dây đai nhựa"]
    topic = client.post("/writing/knowledge/topic", headers=HEADERS, json={"keyword": "dây đai pallet", "frame": "huong_dan"}).json()
    assert "Đai PP khác đai PET" in topic["sheet"] and topic["frame"].startswith('Khung "Hướng dẫn"')


def test_sheet_text_leaves_out_empty_parts():
    assert sheets_text([{"name": "X", "specs": ["Khổ"], "questions": [], "mistakes": []}]) == "X\nThông số phải nêu:\n- Khổ"

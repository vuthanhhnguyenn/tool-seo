from writer.knowledge import MAX_CHARS, load_knowledge


def put(tmp_path, name, text, encoding="utf-8"):
    (tmp_path / f"{name}.md").write_bytes(text.encode("utf-16") if encoding == "utf-16" else text.encode(encoding))


def names(tmp_path, *keywords):
    return [r["name"] for r in load_knowledge(str(tmp_path), list(keywords))]


def test_selects_by_keyword_line(tmp_path):
    put(tmp_path, "bang-dinh", "Từ khóa: băng dính, băng keo\nMàng dày 60 mic")
    put(tmp_path, "tui-giay", "Từ khóa: túi giấy\nGiấy kraft")
    assert load_knowledge(str(tmp_path), ["Băng keo đóng hàng"]) == [{"name": "bang-dinh", "text": "Màng dày 60 mic"}]
    assert names(tmp_path, "thùng", "túi giấy kraft") == ["tui-giay"]
    assert names(tmp_path, "bang dinh trong") == ["bang-dinh"]
    assert names(tmp_path, "xốp nổ") == []


def test_whole_words_only(tmp_path):
    put(tmp_path, "mang-pe", "Từ khóa: pe\nnội dung")
    assert names(tmp_path, "open paper") == []
    assert names(tmp_path, "màng PE") == ["mang-pe"]


def test_ignores_files_it_cannot_use(tmp_path):
    put(tmp_path, "ghi-chu", "hộp carton: nhớ hỏi lại")
    put(tmp_path, "bom", "﻿Từ khóa: hộp carton\nA")
    put(tmp_path, "utf16", "Từ khóa: hộp carton\nB", encoding="utf-16")
    assert names(tmp_path, "hộp carton") == ["bom"]


def test_missing_folder(tmp_path):
    assert load_knowledge(str(tmp_path / "none"), ["hộp carton"]) == []


def test_total_length_capped(tmp_path):
    put(tmp_path, "a", "Từ khóa: hộp\n" + "x" * MAX_CHARS)
    put(tmp_path, "b", "Từ khóa: hộp\ny")
    assert names(tmp_path, "hộp") == ["a"]

"""Prompt bài nhiều ý định: các nhánh theo ý định đọc ý định của từng mục, bài một ý định giữ cách cũ."""

from writer.prompts import load_prompt


def test_prose_checks_reach_writing_and_edits():
    for task in ("intro", "section", "refine", "edit", "section-fix"):
        prompt = load_prompt("writer", task=task)
        for phrase in ("WR-23", "4 câu", "35 từ", "WR-68", "60 từ", "không bịa"):
            assert phrase in prompt.text


def _text(name, task=None):
    prompt = load_prompt(name, task=task)
    return prompt.text + "\n" + prompt.task


def test_planner_explains_both_layouts_and_the_section_intent():
    text = _text("planner")
    for phrase in ("chia khối theo intent", "trộn đều", "trường `intent`", "Mọi ý định đã cho phải có ít nhất một mục"):
        assert phrase in text, phrase


def test_planner_price_rule_is_per_section_not_per_article():
    text = _text("planner")
    assert "Giá và cách đặt hàng: chỉ khi bài là transactional hoặc commercial" not in text
    assert "Giá và cách đặt hàng: chỉ tách mục ở `Trang sản phẩm (product)` hoặc bài/khối có ý định `transactional`" in text
    assert "khối transactional" in text


def test_outline_self_check_covers_the_section_intents():
    assert "mỗi mục có `intent`" in _text("planner", task="outline")


def test_section_writer_reads_its_own_intent():
    text = _text("writer", task="section")
    assert 'dòng "Ý định của mục này"' in text
    assert "không chào hàng" in text


def test_intro_uses_the_main_intent():
    assert 'dòng "Ý định chính của bài"' in _text("writer", task="intro")

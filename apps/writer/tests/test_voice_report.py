import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from voice_report import report  # noqa: E402


def test_counts_per_1000_words_and_keyword_paragraphs():
    body = ("Bạn nên đo hộp trước khi chọn túi giấy cho quà Tết năm nay nhé. " * 5).strip()
    text = body + "\n\nTúi giấy vượt trội, mang đến vẻ chất lượng cao, giúp quà đẹp hơn."
    got = report(text, "túi giấy")
    assert got["words"] == 89
    assert round(got["ban_nen_per_1000"], 1) == round(5 * 1000 / 89, 1)
    assert round(got["sales_per_1000"], 1) == round(3 * 1000 / 89, 1)
    assert got["keyword_paragraph_ratio"] == 1.0
    assert got["dangling_per_1000"] > 0

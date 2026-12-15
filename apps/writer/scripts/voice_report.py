"""So giọng văn của vài bài: uv run python scripts/voice_report.py --keyword "<từ khóa>" a.txt b.txt …

Số liệu chỉ để tham khảo; người đọc mới là người quyết định văn có đạt không.
"""
import argparse
import json
import re
import statistics
import sys
import unicodedata
from pathlib import Path

PHRASES = Path(__file__).resolve().parents[2] / "api" / "src" / "core" / "rules" / "config" / "phrases.vi.json"
DANGLING = re.compile(r",\s*(?:từ đó\s+)?(?:giúp|nhằm|góp phần)\s[^,]*[.!?…]?$")


def _nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text)


def _words(text: str) -> list[str]:
    return [w for w in (re.sub(r"^\W+|\W+$", "", x) for x in _nfc(text).split()) if w]


def _count(text: str, phrase: str) -> int:
    return len(re.findall(rf"(?<!\w){re.escape(_nfc(phrase).lower())}(?!\w)", _nfc(text).lower()))


def report(text: str, focus_keyword: str) -> dict:
    sales = json.loads(PHRASES.read_text(encoding="utf-8"))["salesPhrases"]
    words = len(_words(text)) or 1
    per_1000 = lambda n: n * 1000 / words  # noqa: E731
    prose = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("|"))
    sentences = [s for s in re.split(r"(?<=[.!?…])\s+", _nfc(prose)) if re.search(r"\w", s)]
    lengths = [len(_words(s)) for s in sentences] or [0]
    paragraphs = [p for p in re.split(r"\n\s*\n", text) if p.strip()] or [""]
    return {
        "words": words,
        "sales_per_1000": per_1000(sum(_count(text, p) for p in sales)),
        "ban_nen_per_1000": per_1000(_count(text, "bạn nên")),
        "sentence_mean": statistics.mean(lengths),
        "sentence_stdev": statistics.pstdev(lengths),
        "keyword_paragraph_ratio": sum(_count(p, focus_keyword) > 0 for p in paragraphs) / len(paragraphs),
        "dangling_per_1000": per_1000(sum(bool(DANGLING.search(s.strip())) for s in sentences)),
    }


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    parser.add_argument("--keyword", required=True)
    parser.add_argument("files", nargs="+")
    args = parser.parse_args()
    for name in args.files:
        got = report(Path(name).read_text(encoding="utf-8"), args.keyword)
        print(Path(name).name, " ".join(f"{k}={v:.2f}" if isinstance(v, float) else f"{k}={v}" for k, v in got.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())

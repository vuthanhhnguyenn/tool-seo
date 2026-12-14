"""Offline comparison of matched article runs. No provider calls."""
from math import isfinite
import re
import unicodedata

WEIGHTS = {"accuracy": 25, "intent": 20, "vietnamese": 15, "depth": 15,
           "links": 10, "onpage": 10, "brand": 5}


def weighted_score(scores: dict[str, float]) -> float:
    if scores.keys() != WEIGHTS.keys():
        raise ValueError("Cần đủ bảy tiêu chí chấm bài")
    for key, value in scores.items():
        if isinstance(value, bool) or not isfinite(value) or not 0 <= value <= 5:
            raise ValueError(f"Điểm {key} phải từ 0 đến 5")
    return sum(scores[key] * weight for key, weight in WEIGHTS.items()) / 5


def release_status(metrics: dict[str, float | bool | None]) -> str:
    """A known regression takes precedence over an incomplete evaluation."""
    checks = {
        "scoreDelta": lambda n: n > 0,
        "accuracyDelta": lambda n: n >= 0,
        "intentDelta": lambda n: n >= 0,
        "inventedClaims": lambda n: n == 0,
        "unverifiedFactsPresentedAsVerified": lambda n: n == 0,
        "manualEditsLost": lambda n: n == 0,
        "outlineMedianSec": lambda n: 0 <= n <= 60,
        "draftRefineMedianSec": lambda n: 0 <= n <= 180,
        "editMinutesMax": lambda n: 0 <= n <= 10,
    }
    if metrics.get("uiPassed") is False:
        return "hold"
    incomplete = metrics.get("blindPairs") != 8 or metrics.get("uiPassed") is not True
    for key, check in checks.items():
        value = metrics.get(key)
        if value is None or isinstance(value, bool) or not isfinite(value):
            incomplete = True
        elif not check(value):
            return "hold"
    return "provisional" if incomplete else "ready"


_QUANTITY = re.compile(
    r"(?<![\w.,])(?P<value>\d+(?:[.,]\d+)?)\s*(?P<unit>µm|μm|um|km|mm|cm|m|mg|kg|g|t|ml|l|%)(?=$|[^\w])",
    re.IGNORECASE,
)
_UNITS = {
    "µm": ("length", 0.001), "μm": ("length", 0.001), "um": ("length", 0.001),
    "mm": ("length", 1), "cm": ("length", 10), "m": ("length", 1000), "km": ("length", 1_000_000),
    "mg": ("mass", 1), "g": ("mass", 1000), "kg": ("mass", 1_000_000), "t": ("mass", 1_000_000_000),
    "ml": ("volume", 1), "l": ("volume", 1000), "%": ("percentage", 1),
}
_NEGATIONS = {"khong", "chua", "chang"}


def _plain(value):
    if hasattr(value, "model_dump"):
        return value.model_dump(by_alias=True, exclude_none=True)
    return value if isinstance(value, dict) else {}


def _get(value, key, default=None):
    value = _plain(value)
    if key in value:
        return value[key]
    snake = re.sub(r"(?<!^)(?=[A-Z])", "_", key).lower()
    return value.get(snake, default)


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.casefold().replace("đ", "d"))
    text = "".join(char for char in text if not unicodedata.combining(char))
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def _sentences(text: str) -> list[str]:
    return [part.strip() for part in re.split(r"(?<=[.!?;])\s+|[\r\n]+", text) if part.strip()]


def _fact_sentence(text: str):
    matches = list(_QUANTITY.finditer(text))
    if not matches:
        return None
    facts = []
    for match in matches:
        unit = match.group("unit").casefold()
        dimension, factor = _UNITS[unit]
        value = float(match.group("value").replace(",", "."))
        facts.append((dimension, round(value * factor, 6)))
    skeleton = _normalize(_QUANTITY.sub(" quantity ", text))
    return skeleton, tuple(facts)


def _negation_signature(text: str):
    normalized = _normalize(text)
    negative = any(word in _NEGATIONS for word in normalized.split())
    normalized = re.sub(r"\b(?:khong|co)\s+the\b", "can", normalized)
    words = normalized.split()
    core = tuple(word for word in words if word not in _NEGATIONS)
    return core, negative


def _evidence_records(snapshot: dict) -> list[dict]:
    records = _get(snapshot, "evidence", [])
    if not isinstance(records, list):
        return []
    return [_plain(record) for record in records if isinstance(_plain(record), dict)]


def _trusted_records(records: list[dict]) -> list[dict]:
    return [record for record in records if _get(record, "kind") != "competitor"]


def _section_info(section_id, index, snapshot_sections):
    for section in snapshot_sections:
        if _get(section, "sectionId") == section_id and section_id is not None:
            return section
    if section_id is not None:
        return None
    return snapshot_sections[index] if 0 <= index < len(snapshot_sections) else {}


def _section_records(section, section_id, index, snapshot_sections, records):
    info = _section_info(section_id, index, snapshot_sections)
    source_ids = _get(section, "sourceIds", [])
    source_ids = source_ids if isinstance(source_ids, list) else []
    if info is None:
        return [], source_ids

    evidence_ids = _get(info, "evidenceIds")
    if isinstance(evidence_ids, list):
        allowed = set(evidence_ids)
        candidates = [record for record in records if _get(record, "id") in allowed]
    else:
        candidates = [record for record in records if _get(record, "sectionId") == section_id]
        if not candidates and len(snapshot_sections) <= 1:
            candidates = records

    candidate_ids = {_get(record, "id") for record in candidates}
    invalid_ids = [source_id for source_id in source_ids if source_id not in candidate_ids]
    if source_ids:
        cited = set(source_ids)
        candidates = [record for record in candidates if _get(record, "id") in cited]
    return candidates, invalid_ids


def _surfaces(doc: dict, snapshot: dict):
    draft = _plain(_get(doc, "draft", doc))
    snapshot_sections = _get(snapshot, "sections", [])
    snapshot_sections = snapshot_sections if isinstance(snapshot_sections, list) else []
    records = _trusted_records(_evidence_records(snapshot))
    surfaces = []
    for field in ("title", "h1", "meta", "slug", "intro"):
        text = _get(draft, field, "")
        if isinstance(text, str) and text.strip():
            surfaces.append((text, None, records, []))

    sections = _get(draft, "sections", [])
    sections = sections if isinstance(sections, list) else []
    for index, raw_section in enumerate(sections):
        section = _plain(raw_section)
        info = _section_info(_get(section, "sectionId"), index, snapshot_sections)
        section_id = _get(section, "sectionId", _get(info, "sectionId"))
        evidence, invalid_ids = _section_records(section, section_id, index, snapshot_sections, records)
        for field in ("heading", "text"):
            text = _get(section, field, "")
            if isinstance(text, str) and text.strip():
                surfaces.append((text, section_id, evidence, invalid_ids))

    faq = _get(doc, "faq", [])
    faq = faq if isinstance(faq, list) else []
    for item in faq:
        item = _plain(item)
        section_id = _get(item, "sectionId")
        evidence = records
        if section_id is not None:
            index = next((i for i, s in enumerate(snapshot_sections) if _get(s, "sectionId") == section_id), -1)
            evidence, invalid_ids = _section_records(item, section_id, index, snapshot_sections, records)
        else:
            invalid_ids = []
        for field in ("question", "answer"):
            text = _get(item, field, "")
            if isinstance(text, str) and text.strip():
                surfaces.append((text, section_id, evidence, invalid_ids))
    return surfaces


def _paragraphs(doc: dict):
    draft = _plain(_get(doc, "draft", doc))
    items = [(None, _get(draft, "intro", ""))]
    sections = _get(draft, "sections", [])
    if isinstance(sections, list):
        items.extend((_get(section, "sectionId"), _get(section, "text", "")) for section in sections)
    faq = _get(doc, "faq", [])
    if isinstance(faq, list):
        items.extend((_get(item, "sectionId"), _get(item, "answer", "")) for item in faq)
    found = set()
    repeats = []
    for section_id, text in items:
        if not isinstance(text, str):
            continue
        for paragraph in re.split(r"\n\s*\n", text.strip()):
            normalized = _normalize(paragraph)
            if not normalized:
                continue
            if normalized in found:
                repeats.append((section_id, paragraph.strip()))
            found.add(normalized)
    return repeats


def assess(doc: dict, snapshot: dict, report: dict) -> dict:
    """Return eligibility, reasons, human-check count, and repeated-paragraph count without an LLM."""
    doc, snapshot, report = _plain(doc), _plain(snapshot), _plain(report)
    reasons: list[dict] = []
    checks = 0
    blocked = False
    seen_reasons = set()

    def add(code, message, section_id=None, quote=None, *, blocking=False, count_check=True, **extra):
        nonlocal checks, blocked
        key = (code, section_id, quote, extra.get("ruleId"))
        if key in seen_reasons:
            return
        seen_reasons.add(key)
        reason = {"code": code, "message": message, "blocking": blocking, **extra}
        if section_id is not None:
            reason["sectionId"] = section_id
        if quote:
            reason["quote"] = quote
        reasons.append(reason)
        if count_check:
            checks += 1
        blocked = blocked or blocking

    surfaces = _surfaces(doc, snapshot)
    snapshot_sections = _get(snapshot, "sections", [])
    snapshot_sections = snapshot_sections if isinstance(snapshot_sections, list) else []
    draft = _get(doc, "draft", doc)
    for index, section in enumerate(_get(draft, "sections") or []):
        info = _section_info(_get(section, "sectionId"), index, snapshot_sections)
        section_id = _get(info, "sectionId")
        body = f" {_normalize(_get(section, 'text') or '')} "
        for idea in _get(info, "mustCover") or []:
            phrase = _normalize(idea)
            if phrase and f" {phrase} " not in body:
                add("required_idea_unverified", "Chưa đối chiếu được ý bắt buộc trong mục.", section_id,
                    idea, blocking=True)
    for text, section_id, evidence, invalid_ids in surfaces:
        if invalid_ids:
            add("unverifiable_evidence", "Nguồn của mục không nằm trong chứng cứ đã chụp.", section_id, text,
                blocking=True, evidenceIds=invalid_ids)

        source_texts = [str(_get(record, "excerpt", _get(record, "text", ""))) for record in evidence]
        for sentence in _sentences(text):
            fact = _fact_sentence(sentence)
            if fact:
                skeleton, quantities = fact
                matches = [_fact_sentence(source) for source in source_texts]
                same_context = [source for source in matches if source and source[0] == skeleton]
                if any(source[1] == quantities for source in same_context):
                    add("technical_fact_review", "Thông số kỹ thuật cần người đọc kiểm lại.", section_id, sentence)
                elif same_context:
                    add("fact_contradiction", "Dữ kiện trong bài mâu thuẫn với chứng cứ đã chụp.", section_id, sentence,
                        blocking=True)
                else:
                    add("unverifiable_fact", "Thông số này chưa có chứng cứ phù hợp trong snapshot.", section_id, sentence,
                        blocking=True)

            core, negative = _negation_signature(sentence)
            if len(core) < 2:
                continue
            for source_text in source_texts:
                for source in _sentences(source_text):
                    source_core, source_negative = _negation_signature(source)
                    if core == source_core and negative != source_negative:
                        add("negation_contradiction", "Câu trong bài đảo phủ định so với chứng cứ đã chụp.",
                            section_id, sentence, blocking=True)
                        break

    incomplete = _get(doc, "incomplete", [])
    if isinstance(incomplete, list):
        for item in incomplete:
            if isinstance(item, int) and not isinstance(item, bool) and 0 <= item < len(snapshot_sections):
                section_id = _get(snapshot_sections[item], "sectionId")
            else:
                section_id = item if isinstance(item, str) else None
            add("incomplete", "Mục bài viết chưa hoàn tất.", section_id, blocking=True)

    findings = _get(report, "findings")
    passed = _get(report, "passed")
    if not isinstance(findings, list) or not isinstance(passed, bool) or _get(report, "error") or _get(report, "checkError"):
        add("check_error", "Không có kết quả kiểm tra hợp lệ.", blocking=True)
    else:
        for raw_finding in findings:
            finding = _plain(raw_finding)
            level = _get(finding, "level")
            target = _plain(_get(finding, "target", {}))
            section_id = _get(finding, "sectionId", _get(target, "sectionId"))
            target_index = _get(target, "index")
            if section_id is None and isinstance(target_index, int) and 0 <= target_index < len(snapshot_sections):
                section_id = _get(snapshot_sections[target_index], "sectionId")
            details = {}
            rule_id = _get(finding, "ruleId")
            if rule_id:
                details["ruleId"] = rule_id
            if level:
                details["level"] = level
            if level in ("H", "B"):
                add("rule_blocking", _get(finding, "message", "Còn lỗi cần xử lý."), section_id,
                    _get(finding, "quote"), blocking=True, **details)
            elif level == "W":
                add("rule_warning", _get(finding, "message", "Có gợi ý cần xem lại."), section_id,
                    _get(finding, "quote"), **details)
            else:
                add("check_error", "Kết quả kiểm tra có mức lỗi không hợp lệ.", section_id,
                    _get(finding, "quote"), blocking=True, **details)
        if passed is False and not blocked:
            add("check_error", "Rule engine báo chưa đạt nhưng không có finding giải thích.", blocking=True)

    competitors = _get(snapshot, "competitorTexts", [])
    has_competitor_texts = isinstance(competitors, list) and any(
        (isinstance(item, str) and item.strip())
        or (isinstance(item, dict) and str(_get(item, "text", _get(item, "content", ""))).strip())
        for item in competitors
    )
    if not has_competitor_texts:
        add("competitor_not_compared", "Chưa đối chiếu với văn bản đối thủ; không kết luận tính độc nhất.")

    repeats = _paragraphs(doc)
    for section_id, quote in repeats:
        add("repeated_paragraph", "Đoạn này lặp lại trong bài.", section_id, quote, count_check=False)

    return {"eligible": not blocked, "reasons": reasons, "checks": checks, "repeats": len(repeats)}


def recommend(rows: list[dict]) -> int | None:
    """Return the best eligible articleId from rows carrying eligible/checks/repeats/voiceOrder."""
    if not isinstance(rows, list):
        return None
    candidates = []
    for position, raw_row in enumerate(rows):
        row = _plain(raw_row)
        article_id = _get(row, "articleId")
        checks = _get(row, "checks")
        repeats = _get(row, "repeats")
        voice_order = _get(row, "voiceOrder")
        if _get(row, "eligible") is not True:
            continue
        values = (article_id, checks, repeats, voice_order)
        if any(not isinstance(value, int) or isinstance(value, bool) for value in values):
            continue
        if article_id < 1 or min(checks, repeats, voice_order) < 0:
            continue
        candidates.append((checks, repeats, voice_order, position, article_id))
    return min(candidates)[-1] if candidates else None

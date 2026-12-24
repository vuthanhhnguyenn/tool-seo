import json
import hashlib
import re
import unicodedata
from copy import deepcopy
from collections import Counter
from time import monotonic
from datetime import datetime, timezone
from urllib.parse import urlsplit, urlunsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from pydantic.alias_generators import to_camel
from writer.claude_cli import PROVIDER, ClaudeCliClient
from writer.config import Settings
from writer.context import safe
from writer.llm import MODEL_OVERRIDE
from writer.models import EvidenceRecord, TopicSnapshot
from writer.openai_compat import OpenAiCompatError
from writer.prompts import load_prompt
from writer.store import Store


class ResearchFact(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    text: str
    source_url: str
    excerpt: str = Field(min_length=1, exclude=True)
    evidence_id: str | None = None


class ResearchSource(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    title: str
    url: str


class ResearchResult(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    summary: str
    facts: list[ResearchFact] = Field(default_factory=list)
    sources: list[ResearchSource] = Field(default_factory=list)
    searched_at: str = ""
    evidence: list[EvidenceRecord] = Field(default_factory=list)


def _normalized_url(url: str) -> str | None:
    try:
        parsed = urlsplit(url.strip())
        if parsed.scheme.lower() not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
            return None
        port = parsed.port
        host = parsed.hostname.encode("idna").decode("ascii").lower()
        netloc = f"{host}:{port}" if port and port != (443 if parsed.scheme.lower() == "https" else 80) else host
        return urlunsplit((parsed.scheme.lower(), netloc, parsed.path or "/", parsed.query, ""))
    except (UnicodeError, ValueError):
        return None


def verified_evidence_records(raw_records: list[dict] | None) -> list[dict]:
    """Validate deterministic ids and versions before evidence is reused by a brief or outline."""
    records: dict[str, EvidenceRecord] = {}
    for raw in raw_records or []:
        try:
            record = EvidenceRecord.model_validate(raw)
        except (TypeError, ValueError):
            continue
        normalized = _normalized_url(record.url) if record.url else ""
        if record.url is not None and normalized is None:
            continue
        version = hashlib.sha256(f"{record.kind}\n{normalized or ''}\n{record.excerpt}".encode("utf-8")).hexdigest()
        if record.source_version != version or record.id != "ev_" + version[:16]:
            continue
        records[record.id] = record
    return [record.model_dump(by_alias=True, mode="json") for record in records.values()]


def evidence_snapshot(article: dict) -> list[dict]:
    """Return only code-versioned evidence already stored for an article."""
    return verified_evidence_records((article.get("research") or {}).get("evidence", []))


def make_evidence_record(kind: str, title: str, excerpt: str, url: str | None = None, captured_at: str | None = None) -> dict | None:
    if not excerpt.strip():
        return None
    normalized = _normalized_url(url) if url else ""
    if url and not normalized:
        return None
    version = hashlib.sha256(f"{kind}\n{normalized or ''}\n{excerpt}".encode("utf-8")).hexdigest()
    record = EvidenceRecord(
        id="ev_" + version[:16], kind=kind, title=title, url=url, excerpt=excerpt,
        captured_at=captured_at or datetime.now(timezone.utc).isoformat(), source_version=version,
    )
    return record.model_dump(by_alias=True, mode="json")


def context_evidence(article: dict, docs: list[dict], facts: str, existing: list[dict] | None = None) -> list[dict]:
    """Freeze the exact reference text used for this outline, excluding competitor material."""
    records = {
        item["id"]: item for item in verified_evidence_records(
            existing if existing is not None else evidence_snapshot(article)
        ) if item["kind"] != "competitor"
    }
    captured_at = datetime.now(timezone.utc).isoformat()
    for doc in docs:
        evidence_id = doc.get("evidenceId")
        if evidence_id in records:
            continue
        text = str(doc.get("text") or "")
        name = str(doc.get("name") or "Tài liệu sản phẩm")
        match = re.search(r"^URL:\s*(https?://\S+)", text, re.M)
        record = make_evidence_record("catalog", name, text, match.group(1) if match else None, captured_at)
        if record:
            records[record["id"]] = record
    company = make_evidence_record("company", "Thông tin Hupuna", facts, captured_at=captured_at)
    if company:
        records[company["id"]] = company
    source = article.get("source")
    source_url = article.get("source_url")
    if isinstance(source, dict) and source_url and source.get("url") == source_url:
        excerpt = "\n".join(filter(None, [
            str(source.get("title") or ""), str(source.get("metaDescription") or ""),
            "\n".join(str(item.get("text") or "") for item in source.get("headings", []) if isinstance(item, dict)),
        ]))
        record = make_evidence_record("rewrite", str(source.get("title") or source_url), excerpt, source_url, captured_at)
        if record:
            records[record["id"]] = record
    return list(records.values())


_VOLATILE_SNAPSHOT_KEYS = {
    "snapshotId", "snapshot_id", "digest", "voice", "outlineVersionId", "outline_version_id",
    "articleId", "article_id", "versionId", "version_id", "createdAt", "created_at",
    "updatedAt", "updated_at", "capturedAt", "captured_at", "fetchedAt", "fetched_at",
    "generatedAt", "generated_at", "runAt", "run_at",
}


def _snapshot_content(value):
    if isinstance(value, dict):
        return {key: _snapshot_content(item) for key, item in value.items() if key not in _VOLATILE_SNAPSHOT_KEYS}
    if isinstance(value, list):
        return [_snapshot_content(item) for item in value]
    return value


def snapshot_hash(payload: dict) -> str:
    """SHA-256 of canonical UTF-8 JSON; object key order is irrelevant, array order is not."""
    canonical = json.dumps(_snapshot_content(payload), ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _get(data: dict, camel: str, snake: str | None = None, default=None):
    return data.get(camel, data.get(snake or camel, default))


def _section_id(section: dict, duplicate: int) -> str:
    identity = json.dumps(
        [section.get("level", 2), section.get("heading", ""), section.get("angle", "") , duplicate],
        ensure_ascii=False, separators=(",", ":"),
    )
    return "sec_" + hashlib.sha256(identity.encode("utf-8")).hexdigest()[:16]


def build_topic_snapshot(
    topic: dict,
    doc: dict,
    evidence: list[dict],
    targets_by_section: dict[int, list[dict]] | None = None,
    outline_version_id: int | None = None,
) -> dict:
    """Copy the topic inputs, outline and verified evidence into a voice-neutral frozen snapshot."""
    topic, doc = deepcopy(topic), deepcopy(doc)
    outline = doc["outline"]
    brief = doc["brief"]
    sections = outline.get("sections") or []
    titles = list(outline.get("titles") or ("", "", ""))
    titles = (titles + [""] * 3)[:3]
    requested = _get(doc, "chosenTitle", "chosen_title", 0)
    chosen = requested if isinstance(requested, int) and 0 <= requested < 3 and titles[requested].strip() else next(
        (index for index, value in enumerate(titles) if value.strip()), 0
    )
    title = titles[chosen].strip()
    if not title:
        raise ValueError("Dàn ý không có tiêu đề hợp lệ")

    valid_evidence = verified_evidence_records(evidence)
    allowed_ids = {item["id"] for item in valid_evidence}
    mapped_sections = []
    duplicate_sections: dict[str, int] = {}
    for index, section in enumerate(sections):
        signature = json.dumps(
            [section.get("level", 2), section.get("heading", ""), section.get("angle", "")],
            ensure_ascii=False, separators=(",", ":"),
        )
        duplicate = duplicate_sections.get(signature, 0)
        duplicate_sections[signature] = duplicate + 1
        targets = []
        for target in (targets_by_section or {}).get(index, []):
            mapped = {
                "targetId": target.get("targetId", target.get("id", "")),
                "title": target.get("title", ""),
                "url": target.get("url", ""),
                "kind": target.get("kind", "post"),
            }
            for field in ("summary", "purpose"):
                value = target.get(field)
                if isinstance(value, str) and value.strip():
                    mapped[field] = value.strip()
            evidence_id = target.get("evidenceId", target.get("evidence_id"))
            if isinstance(evidence_id, str) and evidence_id in allowed_ids:
                mapped["evidenceId"] = evidence_id
            targets.append(mapped)
        mapped_sections.append({
            "sectionId": _section_id(section, duplicate),
            "heading": section.get("heading", ""),
            "level": section.get("level", 2),
            "angle": section.get("angle", ""),
            "mustCover": list(section.get("mustCover") or section.get("must_cover") or []),
            "evidenceIds": list(section.get("sourceIds") or section.get("source_ids") or []),
            "targets": targets,
            "targetWords": section.get("targetWords", section.get("target_words", 1)),
        })
    target_words = _get(topic, "targetWords", "target_words")
    if not isinstance(target_words, int) or target_words <= 0:
        target_words = sum(section["targetWords"] for section in mapped_sections) or 1200

    source = _get(topic, "sourceSnapshot", "source_snapshot", _get(topic, "source"))
    source_snapshot = None
    if isinstance(source, dict):
        source_snapshot = {
            "title": source.get("title", ""),
            "metaDescription": source.get("metaDescription", source.get("meta_description", "")),
            "slug": source.get("slug", ""),
            "wordCount": source.get("wordCount", source.get("word_count", 0)),
            "headings": source.get("headings", []),
            "fetchedAt": source.get("fetchedAt", source.get("fetched_at", "")),
        }
    focus = _get(topic, "focusKeyword", "focus_keyword", outline.get("focusKeyword", ""))
    intent = _get(topic, "intent", default=brief.get("intent", "commercial"))
    intents = _get(topic, "intents", default=brief.get("intents") or [intent])
    article_goal = outline.get("articleGoal", outline.get("article_goal", ""))
    data = {
        "outlineVersionId": outline_version_id,
        "focusKeyword": focus,
        "secondaryKeywords": list(_get(topic, "secondaryKeywords", "secondary_keywords", topic.get("secondary", [])) or []),
        "questions": list(topic.get("questions") or []),
        "intent": intent,
        "intents": list(intents),
        "intentLayout": _get(topic, "intentLayout", "intent_layout", brief.get("intentLayout", "blocks")),
        "pageType": _get(topic, "pageType", "page_type", brief.get("pageType", "blog")),
        "reader": outline.get("reader", ""),
        "articleGoal": article_goal,
        "decision": topic.get("decision", article_goal),
        "titles": titles,
        "chosenTitle": chosen,
        "title": title,
        "h1": topic.get("h1") or (outline.get("h1") or "").strip() or title,
        "metaDescription": outline.get("meta", ""),
        "slug": outline.get("slug", ""),
        "faq": list(outline.get("faq") or []),
        "conclusion": topic.get("conclusion") or (sections[-1].get("angle", "") if sections else ""),
        "limits": {"targetWords": target_words},
        "sourceUrl": _get(topic, "sourceUrl", "source_url"),
        "sourceSnapshot": source_snapshot,
        "outline": outline,
        "brief": brief,
        "sections": mapped_sections,
        "evidence": valid_evidence,
    }
    if data["sourceUrl"] is not None and (
        not isinstance(data["sourceUrl"], str) or not _normalized_url(data["sourceUrl"])
    ):
        raise ValueError("URL nguồn phải là HTTP(S)")
    normalized = TopicSnapshot.model_validate(data | {"snapshotId": "snap_" + "0" * 32, "digest": "0" * 64})
    payload = normalized.model_dump(by_alias=True, mode="json")
    digest = snapshot_hash(payload)
    payload["snapshotId"], payload["digest"] = "snap_" + digest[:32], digest
    return TopicSnapshot.model_validate(payload).model_dump(by_alias=True, mode="json")


def validate_topic_snapshot(raw: dict) -> dict:
    """Validate a frozen snapshot and its content hash before handing it to another voice."""
    snapshot = TopicSnapshot.model_validate(raw).model_dump(by_alias=True, mode="json")
    if snapshot_hash(snapshot) != snapshot["digest"] or snapshot["snapshotId"] != "snap_" + snapshot["digest"][:32]:
        raise ValueError("Snapshot không khớp mã kiểm tra")
    records = verified_evidence_records(snapshot.get("evidence", []))
    if any(item["kind"] == "competitor" for item in records):
        raise ValueError("Dữ liệu đối thủ không phải chứng cứ cho bài viết")
    allowed = {item["id"] for item in records}
    for section in snapshot["sections"]:
        if any(value not in allowed for value in section["evidenceIds"]):
            raise ValueError("Dàn ý tham chiếu chứng cứ không thuộc snapshot")
        if any(target.get("evidenceId") not in allowed for target in section["targets"] if target.get("evidenceId")):
            raise ValueError("Đích liên kết tham chiếu chứng cứ không thuộc snapshot")
    return snapshot


def _provider_source_texts(payload: dict) -> dict[str, dict[str, object]]:
    """Extract only source text returned in web-search tool results, not model prose."""
    found: dict[str, dict[str, object]] = {}

    def texts_of(value: object) -> list[str]:
        if isinstance(value, str):
            return [value] if value.strip() else []
        if isinstance(value, list):
            return [text for item in value for text in texts_of(item)]
        if isinstance(value, dict):
            if isinstance(value.get("text"), str):
                return texts_of(value["text"])
            if value.get("type") in ("text", "output_text") and isinstance(value.get("content"), str):
                return texts_of(value["content"])
        return []

    def add_source(value: object) -> None:
        if not isinstance(value, dict):
            return
        url = value.get("url")
        if not isinstance(url, str) or not url.strip():
            return
        title = value.get("title")
        text_fields = ("text", "snippet", "excerpt", "content", "body", "markdown")
        texts = [text for key in text_fields for text in texts_of(value.get(key))]
        current = found.setdefault(url, {"title": title if isinstance(title, str) else "", "texts": []})
        if not current["title"] and isinstance(title, str):
            current["title"] = title
        current["texts"].extend(texts)

    def walk_results(value: object) -> None:
        if isinstance(value, list):
            for child in value:
                walk_results(child)
        elif isinstance(value, dict):
            add_source(value)
            for key in ("sources", "results", "pages", "items"):
                if key in value:
                    walk_results(value[key])

    for item in payload.get("output", []):
        if not isinstance(item, dict) or item.get("type") != "web_search_call":
            continue
        walk_results(item.get("action"))
        walk_results(item.get("results"))
        walk_results(item.get("sources"))

    # A citation annotation verifies that the URL was returned by web search,
    # but it does not expose page text and therefore cannot establish evidence.
    for item in payload.get("output", []):
        if not isinstance(item, dict) or item.get("type") != "message":
            continue
        for content in item.get("content", []):
            if not isinstance(content, dict):
                continue
            for annotation in content.get("annotations", []):
                if not isinstance(annotation, dict) or annotation.get("type") != "url_citation":
                    continue
                url = annotation.get("url")
                if isinstance(url, str) and url.strip():
                    current = found.setdefault(url, {"title": "", "texts": []})
                    if not current["title"] and isinstance(annotation.get("title"), str):
                        current["title"] = annotation["title"]
    return found


_NUMBER = re.compile(r"(?<!\w)\d+(?:[.,]\d+)?")
_UNIT = re.compile(r"\s*(µm|μm|microns?|micromet(?:er|re)s?|mm|cm|km|kg|mg|ml|lít|lit|l|g|gram|gam|mét|met|m|%|lớp|layer|ply|cuộn|cái|chiếc|tấm|lần|ngày|giờ|tháng|năm|tấn|phút)(?!\w)", re.IGNORECASE)
_NEGATION = re.compile(r"\b(không thể|không được|không phải|không|chưa|chẳng|chả|not|never|no)\b", re.IGNORECASE)
_STOP_WORDS = {"va", "la", "duoc", "co", "cho", "trong", "cua", "cac", "mot", "nhung", "nay", "de", "tu", "voi", "theo", "o", "tai", "khi", "den", "tren", "duoi"}


def _number_units(text: str) -> list[tuple[str, str | None]]:
    output = []
    for match in _NUMBER.finditer(text):
        unit = _UNIT.match(text, match.end())
        output.append((match.group().replace(",", "."), unit.group(1).casefold() if unit else None))
    return output


def _words(text: str) -> set[str]:
    if not isinstance(text, str):
        return set()
    folded = "".join(char for char in unicodedata.normalize("NFD", text.casefold()) if unicodedata.category(char) != "Mn")
    return {word for word in re.findall(r"[^\W_]+", folded, re.UNICODE) if len(word) > 2 and word not in _STOP_WORDS}


def fact_text_supported(text: str, excerpt: str) -> bool:
    fact_words = _words(text)
    excerpt_words = _words(excerpt)
    if not fact_words or not fact_words <= excerpt_words:
        return False
    fact_negations = Counter(value.casefold() for value in _NEGATION.findall(text))
    excerpt_negations = Counter(value.casefold() for value in _NEGATION.findall(excerpt))
    if fact_negations != excerpt_negations:
        # Negation count and polarity must be visible in the quoted passage.
        return False
    available = _number_units(excerpt)
    for number, unit in _number_units(text):
        index = next((i for i, candidate in enumerate(available)
                      if candidate[0] == number and (unit is None or candidate[1] == unit)), None)
        if index is None:
            return False
        available.pop(index)
    return True


def _fact_is_supported(fact: ResearchFact, excerpt: str) -> bool:
    return fact_text_supported(fact.text, excerpt)


def _with_verified_evidence(result: ResearchResult, payload: dict, captured_at: str) -> ResearchResult:
    provider_sources = _provider_source_texts(payload)
    sources_by_url: dict[str, ResearchSource] = {}
    fact_evidence: dict[int, str] = {}
    evidence: dict[str, EvidenceRecord] = {}
    for source in result.sources:
        provider = provider_sources.get(source.url)
        if provider is None or not _normalized_url(source.url):
            continue
        actual_title = str(provider["title"] or "").strip() or source.url.split("/", 3)[2]
        sources_by_url[source.url] = ResearchSource(title=actual_title, url=source.url)

    for index, fact in enumerate(result.facts):
        source = sources_by_url.get(fact.source_url)
        provider = provider_sources.get(fact.source_url)
        normalized = _normalized_url(fact.source_url)
        excerpt = fact.excerpt
        if not source or not provider or not normalized or not excerpt:
            continue
        if not any(excerpt in text for text in provider["texts"]):
            continue
        if not _fact_is_supported(fact, excerpt):
            continue
        version = hashlib.sha256(f"web\n{normalized}\n{excerpt}".encode("utf-8")).hexdigest()
        record = EvidenceRecord(
            id="ev_" + version[:16], kind="web", title=source.title, url=source.url,
            excerpt=excerpt, captured_at=captured_at, source_version=version,
        )
        evidence[record.id] = record
        fact_evidence[index] = record.id

    facts = [
        fact.model_copy(update={"evidence_id": fact_evidence.get(index)})
        for index, fact in enumerate(result.facts)
        if _normalized_url(fact.source_url)
    ]

    # Keep only URLs independently returned by the search tool. A citation URL
    # without readable source text may remain visible, but never becomes evidence.
    sources = list(sources_by_url.values())
    return result.model_copy(update={"facts": facts, "sources": sources, "evidence": list(evidence.values()), "searched_at": captured_at})


class ResearchError(Exception):
    pass


class ResearchService:
    def __init__(self, store: Store, settings: Settings, http: httpx.Client | None = None):
        self.store, self.settings, self.owner_http = store, settings, http
        self.http = http or httpx.Client(timeout=settings.research_timeout)

    def _ask_owner(self, question: str) -> dict:
        """The owner's Claude reads the web itself. The pages it names carry no text to check against, so nothing here becomes evidence."""
        client = ClaudeCliClient(self.settings.be_url, self.settings.api_key, self.settings.auth_secret, self.owner_http)
        message = client.messages.create(
            model=MODEL_OVERRIDE.get()[1], messages=[{"role": "user", "content": question}], web=True)
        text = message.content[0].text
        data = json.loads(text[text.find("{"):text.rfind("}") + 1])
        read = [{"url": s.get("url"), "title": s.get("title")} for s in data.get("sources") or [] if isinstance(s, dict)]
        return {"output": [{"type": "web_search_call", "sources": read}, {"type": "message", "content": [{"type": "text", "text": text}]}]}

    def run(self, article: dict) -> dict:
        prompt = load_prompt("planner", task="research")
        keyword = safe(" ".join([article["focus_keyword"], *(article.get("secondary") or [])]))
        source = article.get("source")
        if source:
            headings = "; ".join(h.get("text", "") for h in source.get("headings", []))
            keyword += "\n<bai_cu_can_lam_moi>\nTiêu đề: " + safe(source.get("title", "")) + "\nHeading cũ: " + safe(headings) + "\nHãy tìm thông tin mới, số liệu đã đổi, ý còn thiếu và ý lỗi thời.\n</bai_cu_can_lam_moi>"
        body = {"model": self.settings.model_planning, "input": keyword + "\n" + prompt.task, "max_output_tokens": self.settings.research_max_tokens, "reasoning": {"effort": "low"}, "tools": [{"type": "web_search"}]}
        version = hashlib.sha256(prompt.task.encode()).hexdigest()[:8]
        owner = (MODEL_OVERRIDE.get() or ("",))[0] == PROVIDER
        model = MODEL_OVERRIDE.get()[1] if owner else self.settings.model_planning
        last = None
        for _ in range(2):
            started = monotonic()
            usage = {}
            try:
                payload = self._ask_owner(body["input"]) if owner else self.http.post(self.settings.opencode_base_url.rstrip("/") + "/v1/responses", headers={"Authorization": "Bearer " + self.settings.opencode_api_key}, json=body).raise_for_status().json()
                usage = payload.get("usage") or {}
                text = ""
                for item in payload.get("output", []):
                    for content in item.get("content", []):
                        if content.get("type") in ("output_text", "text"): text += content.get("text", "")
                data = json.loads(text[text.find("{"):text.rfind("}") + 1])
                captured_at = datetime.now(timezone.utc).isoformat()
                result = _with_verified_evidence(ResearchResult.model_validate(data), payload, captured_at)
                data = result.model_dump(by_alias=True, mode="json", exclude_none=True)
                self.store.log_call("research", model, version,
                                    usage.get("input_tokens"), usage.get("output_tokens"), None, None,
                                    True, None, int((monotonic() - started) * 1000))
                return data
            except httpx.TimeoutException as error:
                self.store.log_call("research", model, version, None, None, None, None,
                                    False, "Timeout", int((monotonic() - started) * 1000))
                # A timeout already cost the full wait: trying again would double it.
                raise ResearchError("Tìm tài liệu quá lâu, hãy thử lại") from error
            except (httpx.HTTPError, OpenAiCompatError, ValueError, ValidationError) as error:
                last = error
                self.store.log_call("research", model, version,
                                    usage.get("input_tokens"), usage.get("output_tokens"), None, None,
                                    False, type(error).__name__, int((monotonic() - started) * 1000))
        raise ResearchError("Chưa lấy được tài liệu hợp lệ. Hãy thử lại.") from last

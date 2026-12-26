"""Bước 10 (đặc tả §6.3): dàn ý bằng một lần gọi AI, chấm bằng rule code, FAQ lọc theo PAA, sửa lỗi khi bấm nút."""

import json
import re
from collections.abc import Iterator, Sequence
from urllib.parse import urlsplit

from writer import views
from writer.autofix import auto_fixed, finding_keys
from writer.voice_cleanup import clean_voice
from writer.be_client import BeClient, BeError
from writer.brief import CompetitorOutlineHandoff, build_brief
from writer.complete import MIN_INTERNAL, topic_overlap
from writer.context import excerpt_once, render_facts, render_reference, request_data, tagged
from writer.errors import ApiError
from writer.keywords import SEMANTIC_LIMIT, deaccent, product_name
from writer.llm import Llm, LlmError, LlmIncomplete
from writer.models import Outline, OutlineChatModelOutput, OutlineDoc, OutlineSection
from writer.knowledge import fold
from writer.links import same_topic, words_as_typed
from writer.prompts import load_prompt, writing_rule_packet
from writer.sse import event
from writer.store import Store
from writer.product_profile import priced_products, product_profile
from writer.reading import ensure_conclusion, fill_faq, fill_ideas, fit_lengths, fix_formats, is_conclusion, reading_of, reading_packet
from writer.site_products import (
    bare_name, is_named_by, is_near_product, match_products, names_other_season, names_other_use,
    names_place, names_same_use, names_size, things_named,
)
from writer.research_service import (
    ResearchError,
    ResearchService,
    build_topic_snapshot,
    context_evidence,
    evidence_snapshot,
    validate_topic_snapshot,
    verified_evidence_records,
)
from writer.style import shape_findings, style_of
from writer.templates import frame_of, frame_text
from writer.source_reader import SourceReader, SourceReadError

# Giới hạn một lần gọi lập dàn ý: nhỏ để không bị cắt giữa chừng (đặc tả §6.3).
MAX_TOKENS = 12000  # Bài tra cứu có tới khoảng 30 mục.
MAX_PRODUCT_LINKS = 3
MAX_THINGS = 5
# Dòng gửi lại đúng một lần khi câu trả lời bị cắt (đặc tả §6.3).
SHORTER = "Viết ngắn hơn: angle 1 câu, mỗi ý mustCover dưới 12 từ"


def blocking(report: dict) -> list[dict]:
    return [f for f in report["findings"] if f["level"] in ("H", "B")]


def fixable(report: dict) -> list[dict]:
    # A finding the judge could not check is not something rewriting can repair.
    return [f for f in blocking(report) if not f["message"].startswith("CHECK_ERROR")]


AUTO_FIX_OUTLINE = {"OL-28", "OL-29", "ST-05", "ST-06", "ST-07"}


def auto_fixable(report: dict, rule_ids: set[str]) -> list[dict]:
    return fixable(report) + [
        f for f in report["findings"] if f["level"] == "W" and f["ruleId"] in rule_ids
    ]


def findings_text(findings: list[dict]) -> str:
    return "\n".join(f"{f['ruleId']}: {f['message']}" + (f" | trích: {f['quote']}" if f.get("quote") else "") for f in findings)


def dump(model) -> dict:
    return model.model_dump(by_alias=True, mode="json")


def current_outline(store: Store, article: dict) -> dict:
    version = views.version_of(store, article["outline_version_id"])
    if not version:
        raise ApiError(409, "NO_OUTLINE", "Bài chưa có dàn ý")
    return version


def cut_short(error: Exception) -> bool:
    """Câu trả lời dừng giữa chừng: LlmIncomplete, hoặc LlmError kèm 'bị cắt' theo cách json_call báo hôm nay."""
    return isinstance(error, LlmIncomplete) or "bị cắt" in str(error)


FAQ_HEADINGS = ("cau hoi thuong gap", "faq", "hoi dap")
FAQ_MOST = 6


def drop_faq_sections(outline: Outline) -> None:
    """Câu hỏi thường gặp đã có khối FAQ riêng: một mục H2 về FAQ chỉ làm bài lặp.
    Các câu hỏi AI đặt thành H3 dưới mục đó chuyển sang khối FAQ, nếu để lại chúng sẽ dính vào mục đứng trước."""
    kept, moved, inside = [], [], False
    for s in outline.sections:
        if any(deaccent(s.heading).startswith(h) for h in FAQ_HEADINGS):
            inside = s.level == 2
        elif inside and s.level > 2:
            moved.append(s.heading)
        else:
            inside = False
            kept.append(s)
    outline.sections = kept
    if moved:
        outline.faq = list(dict.fromkeys([*outline.faq, *moved]))[:FAQ_MOST]


# Số mở đầu title, sau dấu hai chấm, "top" hoặc "tổng hợp" là số lượng được hứa, trừ số đo và số lớp.
_COUNTED = re.compile(
    r"(?:(?<![\w])top\s+|^|(?<=[:–|-] )|(?<=tổng hợp )|(?<=gợi ý )|(?<=chia sẻ )|(?<=điểm danh ))(\d{1,2})\s+(?!(?:lớp|cm|mm|m|kg|g|gsm|lít|ml|inch|năm|tháng|ngày|giờ|phút|màu|trong)(?!\w))"
    r"(?=([^\W\d_]+(?:\s+[^\W\d_]+)?))",
    re.IGNORECASE)


def drop_false_counts(outline: Outline, focus: str) -> None:
    """Title hứa "7 tiêu chí" mà dàn ý không có nhóm nào đủ 7 thì bỏ con số, để bài không hứa điều nó không có."""
    main = sum(s.level == 2 and not is_conclusion(s.heading) for s in outline.sections)
    children = [0]
    for s in outline.sections:
        if s.level == 2:
            children.append(0)
        else:
            children[-1] += 1

    def honest(text: str) -> str:
        def keep(found: re.Match) -> str:
            count, noun = int(found[1]), found[2].casefold()
            listed = [len(s.must_cover) for s in outline.sections if noun in s.heading.casefold()]
            promised = found[1] + " " + noun
            return found[0] if count in {main, *children, *listed} or promised in focus.casefold() else "các "
        got = _COUNTED.sub(keep, text)
        if got != text:
            # "7 Tiêu chuẩn quan trọng" thành "Các tiêu chuẩn…"; title viết hoa từng chữ thì giữ nguyên.
            got = re.sub(r"^(các )(\w)(?=\w*\s+(\w))", lambda m: m[1] + (m[2].lower() if m[3].islower() else m[2]), got)
        return got[:1].upper() + got[1:]

    outline.titles = tuple(honest(title) for title in outline.titles)
    if outline.h1:
        outline.h1 = honest(outline.h1)


def fill_semantic(brief: dict, answer: Outline) -> None:
    """Nhóm ngữ nghĩa trống: điền từ entities AI đề xuất, nguồn ai (§6.3); có sẵn thì giữ nguyên."""
    if brief["keywordSet"]["semantic"] or not answer.entities:
        return
    brief["keywordSet"]["semantic"] = [
        {"keyword": text, "source": "ai", "volume": None}
        for text in list(dict.fromkeys(answer.entities))[:SEMANTIC_LIMIT]
    ]


class OutlineService:
    def __init__(self, store: Store, be: BeClient, llm: Llm, knowledge_dir: str = "./data/knowledge", settings=None):
        self.store, self.be, self.llm = store, be, llm
        self.knowledge_dir = knowledge_dir
        self._settings = settings

    def _locked(self, article: dict) -> list[str]:
        version = views.version_of(self.store, article["outline_version_id"])
        return version["content"]["brief"]["lockedHeadings"] if version else []

    def _context(
        self,
        article: dict,
        locked: list[str],
        keywords: dict | None = None,
        evidence: list[dict] | None = None,
    ) -> tuple[dict, str, str, list[str], CompetitorOutlineHandoff | None, list[dict]]:
        """Trả brief, tài liệu cho rule, cache và đúng một handoff đối thủ đã kiểm schema.

        `keywords` là bộ từ khóa đã lưu (người dùng có thể đã bỏ hoặc thêm chip): dùng nó thay bộ mới dựng.
        """
        context_article = article
        if evidence is not None:
            research = dict(article.get("research") or {})
            research["evidence"] = verified_evidence_records(evidence)
            context_article = article | {"research": research}
        company = {} if article.get("research_mode") else self.be.company()
        brief, catalog, catalog_text, competitor_insights = build_brief(
            self.store, self.be, context_article, locked, self.knowledge_dir, company)
        if keywords is not None:
            brief["keywordSet"] = keywords
        facts = "" if article.get("research_mode") else render_facts(article, company, priced_products(self.be, article))
        frozen_evidence = context_evidence(context_article, catalog, facts, evidence)
        # render_reference đã tự khử thẻ trong dữ liệu; bọc bằng tagged() sẽ làm hỏng thẻ <san_pham>.
        cached = [f"<tham_khao>\n{render_reference(catalog)}\n</tham_khao>", tagged("thong_tin_hupuna", facts)]
        cached += reading_packet(reading_of(self.be, article))
        cached.extend(writing_rule_packet(self.be, "outline"))
        return brief, facts, catalog_text, cached, competitor_insights, frozen_evidence

    def _question(self, article: dict, brief: dict, competitor_insights: CompetitorOutlineHandoff | None = None) -> str:
        parts = [request_data(article, brief), tagged("khung_bai", frame_text(frame_of(self.store, article)))]
        frames = []
        for recent in self.store.list_articles(None, None):
            if recent["id"] == article["id"] or recent["group_id"] != article["group_id"]:
                continue
            version = views.version_of(self.store, recent["outline_version_id"])
            if version:
                headings = [s["heading"] for s in version["content"]["outline"]["sections"] if s.get("level", 2) == 2]
                if headings:
                    frames.append(" → ".join(headings))
            if len(frames) == 3:
                break
        if frames:
            parts.append(tagged("du_lieu", "Khung các bài gần đây cùng nhóm (đừng lặp thứ tự khung):\n" + "\n".join(frames)))
        style = style_of(article["style"])
        try:
            samples = self.be.site_outlines(article["focus_keyword"])
        except BeError:
            samples = []
        source_url = (article.get("source_url") or "").rstrip("/")
        samples = [sample for sample in samples if sample["url"].rstrip("/") != source_url][:3]
        if samples:
            examples = []
            for sample in samples:
                lines = [f"Bài: {sample['title']}"]
                for heading in sample["headings"]:
                    if heading["level"] == 2:
                        lines.append(f"H2 {heading['text']}")
                    elif style["allowH3"] and heading["level"] == 3:
                        lines.append(f"  H3 {heading['text']}")
                examples.append("\n".join(lines))
            parts.append(tagged("heading_bai_hupuna", "\n\n".join(examples)))
        if style.get("addLinks", True):
            if article.get("idea_links") is None:
                article["idea_links"] = self.idea_links(
                    article["focus_keyword"], article.get("secondary", []), article.get("source_url"),
                )
            if article["idea_links"]:
                rows = [
                    {key: target[key] for key in ("targetId", "title", "kind", "purpose") if key in target}
                    | ({"noiDung": target["summary"][:300]} if target.get("summary") else {})
                    for target in article["idea_links"]
                ]
                parts.append(tagged("lien_ket_du_kien", json.dumps(rows, ensure_ascii=False)))
                parts.append(
                    "Lập dàn ý theo ý định tìm kiếm và các trang đích đã chọn trong <lien_ket_du_kien>. "
                    "Đây là các trang sản phẩm/bài viết đã có thật trên website Hupuna: KHÔNG tách H2 đào sâu trùng chủ đề "
                    "với các trang này (tránh ăn thịt từ khóa nội bộ); chỉ nhắc ngắn vừa đủ để dẫn sang rồi ghi targetId "
                    "vào linkTargetIds của mục phù hợp. noiDung là điều trang đó đang viết, chỉ dẫn sang khi mục nói đúng ý ấy. "
                    "Có trang kind \"product\" hợp thì gắn ít nhất một trang vào mục nói về lúc người đọc cần chọn hoặc dùng món đó."
                    " Không bắt buộc mọi H2 đều phải có link — chỉ gắn ở mục thật sự khớp ngữ cảnh và hữu ích cho người đọc. Mỗi ID chỉ dùng một lần, tối đa một link nội bộ và "
                    "một link ngoài mỗi mục. Bỏ qua trang lệch chủ đề hoặc sai quy cách. "
                    "Không tạo mục chỉ để đặt link. Không trả URL hay linkTargets."
                )
        mandatory = [i for i in brief["requiredIdeas"] if i["id"].startswith("Y")]
        if mandatory:
            parts.append(tagged("y_bat_buoc", "\n".join(f"{i['id']}: {i['text']}" for i in mandatory)))
        opportunities = [i for i in brief["requiredIdeas"] if i["id"].startswith("O")]
        if opportunities:
            parts.append(tagged("co_hoi", "\n".join(f"{i['id']}: {i['text']}" for i in opportunities)))
        if brief["competitorHeadings"]:
            parts.append(tagged("heading_doi_thu", "\n".join(brief["competitorHeadings"])))
        if brief["competitorWordCounts"]:
            average = round(sum(brief["competitorWordCounts"]) / len(brief["competitorWordCounts"]))
            parts.append(tagged("du_lieu", f"Bài top trung bình {average} từ (chỉ để tham khảo, không đổi độ dài đã chọn)"))
        if competitor_insights:
            insights = [
                "Đây chỉ là gợi ý độ phủ từ đối thủ, không phải dữ kiện đã xác minh; tuyệt đối không dùng URL đối thủ làm chứng cứ hoặc gán sourceId từ handoff.",
                f"Số trang đọc được: {len(competitor_insights.sources)}" + (" — độ tin cậy thấp vì có dưới 3 trang." if len(competitor_insights.sources) < 3 else ""),
            ]
            for label, values in (
                ("Ý cần có", competitor_insights.mandatory_topics),
                ("Khoảng trống", competitor_insights.missing_topics),
                ("Cơ hội", competitor_insights.opportunities),
                ("Cấu trúc gợi ý", competitor_insights.suggested_h2_h3),
            ):
                if values:
                    insights.append(label + ":\n" + "\n".join(f"- {value}" for value in values))
            if competitor_insights.priorities:
                insights.append("Ưu tiên:\n" + "\n".join(
                    f"- {item.topic} ({item.priority}): {item.reason}" for item in competitor_insights.priorities
                ))
            parts.append(tagged("goi_y_doi_thu_chua_xac_minh", "\n".join(insights)))
        parts.append(tagged("bo_tu_khoa", self._keywords_text(brief)))
        return "\n".join(parts)

    @staticmethod
    def _evidence_packet(evidence: list[dict], shared: Sequence[str] = ()) -> str:
        if not evidence:
            return ""
        rows = [
            f"{item['id']} | {item['title']} | {item.get('url') or ''}\n{excerpt_once(item, shared)}"
            for item in evidence
        ]
        return tagged("snapshot_chung_cu_duoc_phep", "Chỉ các mã dưới đây mới được gán vào sourceIds của mục:\n" + "\n\n".join(rows))

    @staticmethod
    def _keywords_text(brief: dict) -> str:
        pack = brief["keywordSet"]
        lines = []
        if pack["longTail"]:
            lines.append("Từ khóa dài (giao cho mục qua secondary; dạng câu hỏi nên thành heading của mục khi hợp ý định):")
            for item in pack["longTail"]:
                volume = f", lượt tìm {item['volume']}" if item.get("volume") is not None else ""
                lines.append(f"- {item['keyword']} (nguồn {item['source']}{volume})")
        if pack["lsi"]:
            lines.append("Cụm LSI (đưa vào terms, mỗi cụm giao đúng một mục):")
            lines += [f"- {item['keyword']}" for item in pack["lsi"]]
        if pack["semantic"]:
            lines.append("Nhóm ngữ nghĩa (giữ nguyên văn vào entities, chia cho terms):")
            lines += [f"- {item['keyword']}" for item in pack["semantic"]]
        else:
            lines.append("Nhóm ngữ nghĩa chưa có: hãy tự đề xuất trong entities, lấy từ heading đối thủ, câu hỏi PAA, từ khóa phụ và tài liệu sản phẩm tham khảo.")
        return "\n".join(lines)

    def _check(self, article: dict, doc: dict, facts: str, catalog_text: str, judge: bool = False) -> dict:
        brief_for_api = doc["brief"]
        report = self.be.check_outline({
            "outline": doc["outline"], "brief": brief_for_api, "facts": facts,
            "catalogText": catalog_text, "useJudge": judge,
        })
        # The shape the user chose is checked here: the core rules know nothing about it.
        shape = shape_findings(doc["outline"], style_of(article["style"]), frame_of(self.store, article))
        if not shape:
            return report
        passed = report["passed"] and not any(f["level"] in ("H", "B") for f in shape)
        return report | {"passed": passed, "findings": [*report["findings"], *shape]}

    def _doc(
        self,
        article: dict,
        outline: Outline,
        brief: dict,
        chosen: int = 0,
        evidence: list[dict] | None = None,
        previous_outline: dict | None = None,
    ) -> dict:
        data = dump(outline) | {"focusKeyword": article["focus_keyword"]}
        snapshot = verified_evidence_records(evidence) if evidence is not None else evidence_snapshot(article)
        keep = [article["focus_keyword"]]
        data["titles"] = [clean_voice(title, keep)[0] for title in data["titles"]]
        data["meta"] = clean_voice(data["meta"], keep)[0]
        # A heading the user wrote or edited is locked (G-07): never reword it.
        locked = {" ".join(h.casefold().split()) for h in brief.get("lockedHeadings") or []}
        for section in data["sections"]:
            if " ".join(section["heading"].casefold().split()) not in locked:
                section["heading"] = clean_voice(section["heading"], keep)[0]
        allowed = {item["id"] for item in snapshot}
        prior_by_heading: dict[str, list[str]] = {}
        if previous_outline:
            for section in previous_outline.get("sections", []):
                key = " ".join(section.get("heading", "").casefold().split())
                if key:
                    prior_by_heading.setdefault(key, section.get("sourceIds") or [])
        planned = {t["targetId"]: t for t in article.get("idea_links") or []}
        if not style_of(article["style"]).get("addLinks", True):
            planned.clear()
        used = set()
        for section in data.get("sections", []):
            section.pop("linkTargets", None)
            ids = section.pop("linkTargetIds", None)
            if ids is not None and planned:
                links = []
                for target_id in ids:
                    target = planned.get(target_id)
                    if not target or target_id in used:
                        continue
                    context = fold(" ".join([section["heading"], section["angle"], *section["mustCover"]]))
                    if self._different_layers(context, fold(target["title"])):
                        continue
                    if any((t["kind"] == "external") == (target["kind"] == "external") for t in links):
                        continue
                    links.append(target)
                    used.add(target_id)
                section["linkTargets"] = links
            source_ids = section.get("sourceIds") or []
            if not source_ids:
                key = " ".join(section.get("heading", "").casefold().split())
                source_ids = prior_by_heading.get(key, [])
            section["sourceIds"] = list(dict.fromkeys(
                value for value in source_ids if isinstance(value, str) and value in allowed
            ))
        return {"outline": data, "chosenTitle": chosen, "brief": brief, "evidence": snapshot}

    def _save(self, article: dict, doc: dict, report: dict, author: str, note: str, user: str) -> int:
        version = self.store.add_version(article["id"], "outline", doc, report, author, note, user)
        status = "draft" if article["draft_version_id"] else "outline_review"
        self.store.update_article(article["id"], outline_version_id=version, status=status, approved_version_id=None)
        return version

    @staticmethod
    def _topic_article(topic: dict) -> dict:
        focus = str(topic.get("focusKeyword", topic.get("focus_keyword", ""))).strip()
        intent = topic.get("intent", "commercial")
        intents = topic.get("intents") or [intent]
        source = topic.get("sourceSnapshot", topic.get("source_snapshot", topic.get("source")))
        source_url = topic.get("sourceUrl", topic.get("source_url"))
        return {
            "id": -1,
            "focus_keyword": focus,
            "secondary": list(topic.get("secondaryKeywords", topic.get("secondary_keywords", [])) or []),
            "questions": list(topic.get("questions") or []),
            "group_id": topic.get("groupId", topic.get("group_id", 0)),
            "intent": intent,
            "intents": list(intents),
            "intent_layout": topic.get("intentLayout", topic.get("intent_layout", "blocks")),
            "page_type": topic.get("pageType", topic.get("page_type", "blog")),
            "source_url": source_url,
            "source": (source | {"url": source_url}) if isinstance(source, dict) and source_url else source,
            "research_mode": bool(topic.get("researchMode", topic.get("research_mode", False))),
            "research": topic.get("research"),
            "notes": str(topic.get("notes") or ""),
            "facts": str(topic.get("facts") or ""),
            "competitor_run_id": topic.get("competitorRunId", topic.get("competitor_run_id")),
            # Shared outline generation must not inherit one article's voice.
            "style": {},
            "status": "new",
            "outline_version_id": None,
            "draft_version_id": None,
            "approved_version_id": None,
        }

    @staticmethod
    def _outline_evidence_problem(outline: Outline, evidence: list[dict]) -> str | None:
        allowed = {item["id"]: item for item in evidence}
        for section in outline.sections:
            for source_id in section.source_ids:
                if source_id not in allowed:
                    return "UNKNOWN_EVIDENCE"
                if allowed[source_id]["kind"] == "competitor":
                    return "COMPETITOR_EVIDENCE"
        return None

    @staticmethod
    def _valid_target_url(value: object) -> bool:
        if not isinstance(value, str):
            return False
        try:
            parsed = urlsplit(value)
            return parsed.scheme.lower() in ("http", "https") and bool(parsed.hostname) and not parsed.username and not parsed.password
        except ValueError:
            return False

    def _addable(self, target: dict) -> bool:
        """A link added after the outline was made: a page of our site, or an allowed outside link."""
        url = target.get("url")
        if not self._valid_target_url(url):
            return False
        if target.get("kind") == "external":
            try:
                allowed = json.loads(getattr(self._settings, "external_links", "[]"))
                return any(item.get("url") == url for item in allowed)
            except (ValueError, TypeError, AttributeError):
                return False
        site = urlsplit(getattr(self._settings, "site_url", "")).hostname or ""
        return urlsplit(url).hostname.removeprefix("www.") == site.removeprefix("www.")

    def _add_section_links(self, article: dict, section: dict, others: list[dict], evidence: list[dict]) -> None:
        """The user asked the AI for links: give this section pages no other section already has."""
        scoped = self._snapshot_targets(
            Outline.model_construct(sections=[OutlineSection.model_validate(section)]), evidence,
            article["focus_keyword"], article.get("secondary", []), article.get("source_url"),
        )
        current = section.get("linkTargets") or []
        used = {target["url"] for item in [*others, section] for target in item.get("linkTargets") or []}
        found = [target for target in scoped.get(0, []) if target["url"] not in used]
        section["linkTargets"] = (current + found)[:2]

    def _snapshot_targets(self, outline: Outline, evidence: list[dict], focus: str,
                          secondary: list[str], source_url: str | None = None) -> dict[int, list[dict]]:
        terms = list(dict.fromkeys(
            value.strip()
            for section in outline.sections
            for value in (section.heading, *section.must_cover, *section.terms)
            if value.strip()
        ))
        targets = self._link_candidates([focus, *secondary, *terms], evidence, source_url)
        return self._match_targets(outline, targets)

    def idea_links(self, focus: str, secondary: list[str], source_url: str | None = None,
                   skip: frozenset[str] = frozenset()) -> list[dict]:
        # Hỏi riêng từ khóa chính trước: hơn chục từ khóa phụ hỏi chung thì trang trùng nhiều chữ lặt vặt lấn mất trang đúng món.
        candidates = self._link_candidates([focus], [], source_url)
        if secondary:
            known = {t["url"] for t in candidates}
            candidates += [t for t in self._link_candidates([focus, *secondary], [], source_url) if t["url"] not in known]
        thing = bare_name(product_name(focus))

        def fits(t: dict) -> bool:
            return t["kind"] == "product" and not names_other_use(t["title"], focus) and not names_other_season(t["title"], focus) and (
                is_named_by({"name": t["title"]}, [focus, *secondary]) or is_near_product(t["title"], focus))

        if thing != focus and not any(map(fits, candidates)):
            # Từ khóa dài chỉ khớp bài viết; tìm thêm bằng tên món để có trang sản phẩm.
            candidates += [t for t in self._link_candidates([thing], [], source_url) if t["kind"] == "product"]
        selected = {}
        counts = {True: 0, False: 0}
        topic = " ".join([focus, *secondary])
        has_place_page = False
        products = 0

        def order(t: dict) -> tuple:
            # Trang sản phẩm đứng trước để bài dẫn tới món đang bán, rồi tới trang gần từ khóa nhất, vì chỉ lấy vài trang.
            product = t["kind"] == "product"
            return (not product, product and not is_named_by({"name": t["title"]}, [focus]), product and names_size(t["title"]),
                    -len(words_as_typed(focus, focus) & words_as_typed(t["title"], focus)))

        for target in sorted(candidates, key=order):
            external = target["kind"] == "external"
            if external and topic_overlap(focus, target["title"]) < 2:
                continue
            if target["kind"] in ("post", "page") and not same_topic(target["title"], [focus, *secondary]):
                continue
            # "Khay đựng gà quay" không phải trang nên dẫn từ bài "khay carton lạnh".
            if target["kind"] == "product":
                named = is_named_by({"name": target["title"]}, [focus, *secondary])
                if not fits(target) or products >= (MAX_PRODUCT_LINKS if named else MAX_PRODUCT_LINKS - 1):
                    continue
            if not external and (names_other_use(target["title"], focus) or names_other_season(target["title"], topic)):
                continue
            # Trang bán hàng theo tỉnh chỉ hợp với bài cũng nói về một nơi, trừ một trang nói đúng món của bài.
            place_page = not external and names_place(target["title"]) and not names_place(topic)
            if place_page and (has_place_page or not names_same_use(target["title"], focus)):
                continue
            if target["url"] in selected or target["url"].rstrip("/") in skip or counts[external] >= (2 if external else 5):
                continue
            counts[external] += 1
            products += target["kind"] == "product"
            has_place_page = has_place_page or place_page
            purpose = ("đọc tài liệu tham khảo" if external else
                       "xem quy cách sản phẩm" if target["kind"] == "product" else "đọc thêm hướng dẫn")
            selected[target["url"]] = {"purpose": purpose, **target}
        return list(selected.values())

    def _link_named_things(self, sections: list[dict], source_url: str | None) -> None:
        """Từ khóa như "mã FEFCO" không phải món nào nên website không có trang trùng tên;
        khi đó heading gọi tên món nào thì mục ấy dẫn tới trang của món đó."""
        used: set[str] = set()
        asked: set[str] = set()
        for section in sections:
            for thing in things_named([section["heading"]]):
                if thing in asked or len(asked) == MAX_THINGS:
                    continue
                asked.add(thing)
                words = set(thing.split())
                page = next((t for t in self.idea_links(thing, [], source_url)
                             if t["kind"] != "external" and t["url"] not in used and "đựng" not in t["title"].lower()
                             and not self._different_layers(fold(section["heading"]), fold(t["title"]))
                             and words <= set(re.findall(r"\w+", t["title"].lower()))), None)
                if page and len(section.get("linkTargets") or []) < 2:
                    section["linkTargets"] = [*(section.get("linkTargets") or []), page]
                    used.add(page["url"])

    def _link_candidates(self, terms: list[str], evidence: list[dict], source_url: str | None) -> list[dict]:
        terms = list(dict.fromkeys(terms))
        try:
            raw_targets = self.be.link_targets(terms)
        except BeError:
            raw_targets = []
        targets = []
        allowed_evidence = {item["id"] for item in evidence}
        source = urlsplit(source_url) if self._valid_target_url(source_url) else None

        def add(raw: dict, fallback: bool = False) -> None:
            kind = raw.get("kind")
            raw_id = raw.get("id", raw.get("targetId"))
            if kind not in ("post", "page", "product", "external") or raw_id is None:
                return
            target_id = str(raw_id)
            if ":" not in target_id:
                target_id = f"{kind}:{target_id}"
            title, url = str(raw.get("title", raw.get("name", ""))).strip(), raw.get("url")
            if not title or not self._valid_target_url(url):
                return
            candidate = urlsplit(url)
            if source and (
                candidate.hostname == source.hostname
                and candidate.path.rstrip("/") == source.path.rstrip("/")
            ):
                return
            target = {"targetId": target_id, "title": title, "url": url, "kind": kind}
            summary = raw.get("summary") or (raw.get("description") if fallback else None)
            if isinstance(summary, str) and summary.strip():
                target["summary"] = summary.strip()[:1000]
            purpose = raw.get("purpose")
            if isinstance(purpose, str) and purpose.strip():
                target["purpose"] = purpose.strip()[:500]
            evidence_id = raw.get("evidenceId", raw.get("evidence_id"))
            if isinstance(evidence_id, str) and evidence_id in allowed_evidence:
                target["evidenceId"] = evidence_id
            targets.append(target)

        if isinstance(raw_targets, list):
            for item in raw_targets:
                if isinstance(item, dict):
                    add(item)
        if not targets:
            try:
                products = self.be.products()
            except BeError:
                products = []
            for item in match_products([p for p in products if not p.get("noindex")], terms, limit=20):
                add(item | {"kind": "product"}, fallback=True)
        try:
            external = json.loads(getattr(self._settings, "external_links", "[]"))
        except (ValueError, TypeError):
            external = []
        for index, target in enumerate(external if isinstance(external, list) else []):
            if isinstance(target, dict):
                add({
                    "kind": "external", "id": f"ext:{index}",
                    "title": target.get("title") or "", "url": target.get("url"),
                })

        return targets

    @staticmethod
    def _different_layers(context: str, title: str) -> bool:
        layers = set(re.findall(r"\b(\d+)\s+lop\b", context))
        title_layers = set(re.findall(r"\b(\d+)\s+lop\b", title))
        return bool(layers and title_layers and layers.isdisjoint(title_layers))

    @classmethod
    def _match_targets(cls, outline: Outline, targets: list[dict]) -> dict[int, list[dict]]:
        scoped: dict[int, list[dict]] = {}
        used_urls: set[str] = set()
        counts = {"internal": 0, "external": 0}
        caps = {"internal": 5, "external": 2}
        for index, section in enumerate(outline.sections):
            section_text = fold(" ".join([section.heading, section.angle, *section.must_cover, *section.terms]))
            section_tokens = {word for word in section_text.split() if len(word) >= 3}
            matches = []
            for target in targets:
                title = fold(target["title"])
                if cls._different_layers(section_text, title):
                    continue
                overlap = len(section_tokens & {word for word in title.split() if len(word) >= 3})
                exact = bool(title and title in section_text)
                if exact or overlap >= 2:
                    matches.append(((exact, overlap + (target["kind"] == "product")), target))
            selected = []
            picked: set[str] = set()
            for _, target in sorted(matches, key=lambda item: item[0], reverse=True):
                group = "external" if target["kind"] == "external" else "internal"
                if target["url"] in used_urls or group in picked or counts[group] >= caps[group]:
                    continue
                purpose = ("đọc tài liệu tham khảo" if group == "external" else
                           "xem quy cách sản phẩm" if target["kind"] == "product" else "đọc thêm hướng dẫn")
                selected.append({"purpose": purpose, **target})
                counts[group] += 1
                picked.add(group)
                used_urls.add(target["url"])
            if selected:
                scoped[index] = selected
        return scoped

    def _plan_outline_links(self, article: dict, doc: dict, previous_outline: dict | None = None,
                            *, add_new: bool = True) -> dict[int, list[dict]]:
        """Choose the destinations before the draft exists; explicit removals survive another outline pass."""
        sections = doc["outline"]["sections"]
        previous = {
            fold(section["heading"]): section["linkTargets"]
            for section in (previous_outline or {}).get("sections", [])
            if "linkTargets" in section
        }
        reserved = {t["url"] for s in sections for t in previous.get(fold(s["heading"]), [])}
        for section in sections:
            heading = fold(section["heading"])
            if heading in previous:
                section["linkTargets"] = previous[heading]
            elif "linkTargets" in section and reserved:
                section["linkTargets"] = [t for t in section["linkTargets"] if t["url"] not in reserved]
        add_new = add_new and style_of(article["style"]).get("addLinks", True)
        available = article.get("idea_links")
        if add_new and any("linkTargets" not in section for section in sections):
            if available is None:
                available = self.idea_links(article["focus_keyword"], article.get("secondary", []), article.get("source_url"))
            used = {t["url"] for section in sections for t in section.get("linkTargets", [])}
            remaining = [s for s in sections if "linkTargets" not in s]
            matches = self._match_targets(
                Outline.model_construct(sections=[OutlineSection.model_validate(s) for s in remaining]),
                [t for t in available if t["url"] not in used],
            )
            for index, section in enumerate(remaining):
                section["linkTargets"] = matches.get(index, [])
        if add_new:
            self._top_up_links(available or [], sections, previous)
            if not any(target["kind"] != "external" for s in sections for target in s.get("linkTargets") or []):
                self._link_named_things([s for s in sections if fold(s["heading"]) not in previous], article.get("source_url"))
        for section in sections:
            section.setdefault("linkTargets", [])
        return {index: section["linkTargets"] for index, section in enumerate(sections)}

    def _top_up_links(self, available: list[dict], sections: list[dict], previous: dict[str, list[dict]]) -> None:
        """Đủ MIN_INTERNAL trang nội bộ và ít nhất một trang sản phẩm cho cả bài; mục đã có từ dàn ý trước thì giữ đúng lựa chọn của người dùng."""
        def internal(section: dict) -> int:
            return sum(t["kind"] != "external" for t in section.get("linkTargets") or [])

        def has_product() -> bool:
            return any(t["kind"] == "product" for s in sections for t in s.get("linkTargets") or [])

        used = {t["url"] for s in sections for t in s.get("linkTargets") or []}
        open_sections = [s for s in sections if fold(s["heading"]) not in previous]
        if not open_sections:
            return
        for target in available:
            # Đủ số trang rồi thì chỉ thêm một trang sản phẩm khi bài chưa có trang nào.
            if sum(map(internal, sections)) >= MIN_INTERNAL and (target["kind"] != "product" or has_product()):
                continue
            if target["kind"] == "external" or target["url"] in used:
                continue
            ranked = []
            for order, section in enumerate(open_sections):
                text = " ".join([section["heading"], section.get("angle") or "", *(section.get("mustCover") or []), *(section.get("terms") or [])])
                shared = topic_overlap(text, target["title"])
                if len(section.get("linkTargets") or []) < 2 and shared >= 2 and not self._different_layers(fold(text), fold(target["title"])):
                    ranked.append((internal(section), -shared, order, section))
            if not ranked:
                continue
            section = min(ranked, key=lambda item: item[:3])[3]
            section["linkTargets"] = [*(section.get("linkTargets") or []), target]
            used.add(target["url"])

    def prepare_topic(self, topic: dict) -> dict:
        """Freeze one voice-neutral topic snapshot; callers reuse the returned snapshot for each voice."""
        page_type = topic.get("pageType", topic.get("page_type")) if isinstance(topic, dict) else None
        def review(reason: str, report: dict | None = None) -> dict:
            result = {"status": "needs_review", "snapshotId": None, "snapshot": None, "reasons": [reason]}
            if page_type is not None:
                result["pageType"] = page_type
            if report is not None:
                result["report"] = report
            return result

        if not isinstance(topic, dict):
            return review("INVALID_TOPIC")
        requested_snapshot_id = topic.get("snapshotId", topic.get("snapshot_id"))
        if requested_snapshot_id and not isinstance(topic.get("snapshot"), dict):
            stored = self.store.get_topic_snapshot(requested_snapshot_id)
            if not stored:
                return review("SNAPSHOT_NOT_FOUND")
            try:
                frozen = validate_topic_snapshot(stored)
            except (TypeError, ValueError):
                return review("INVALID_SNAPSHOT")
            return {"status": "ready", "snapshotId": frozen["snapshotId"], "snapshot": frozen, "reasons": []}
        if isinstance(topic.get("snapshot"), dict):
            try:
                frozen = validate_topic_snapshot(topic["snapshot"])
                frozen = self.store.save_topic_snapshot(frozen)
            except (TypeError, ValueError):
                return review("INVALID_SNAPSHOT")
            return {"status": "ready", "snapshotId": frozen["snapshotId"], "snapshot": frozen, "reasons": []}

        article_id = topic.get("articleId", topic.get("article_id"))
        selected_version_id = topic.get("outlineVersionId", topic.get("outline_version_id"))
        version = self.store.get_version(selected_version_id) if selected_version_id is not None else None
        if selected_version_id is not None and (not version or version["kind"] != "outline"):
            return review("OUTLINE_VERSION_NOT_FOUND")
        if version:
            if article_id is not None and version["article_id"] != article_id:
                return review("OUTLINE_VERSION_MISMATCH")
            article = self.store.get_article(version["article_id"])
            if not article:
                return review("ARTICLE_NOT_FOUND")
            article["style"] = {}
            doc = version["content"]
            page_type = article["page_type"]
            if isinstance(doc.get("snapshot"), dict):
                try:
                    frozen = validate_topic_snapshot(doc["snapshot"])
                except (TypeError, ValueError):
                    return review("INVALID_SNAPSHOT")
                return {"status": "ready", "snapshotId": frozen["snapshotId"], "snapshot": frozen, "reasons": []}
            evidence = verified_evidence_records(doc.get("evidence", []))
            try:
                parsed_outline = Outline.model_validate(doc["outline"])
            except (KeyError, TypeError, ValueError):
                return review("EMPTY_OUTLINE")
            problem = self._outline_evidence_problem(parsed_outline, evidence)
            if problem:
                return review(problem)
            brief = doc.get("brief") or {}
            report = None
            facts = article.get("facts", "")
            catalog_text = "\n".join(item["excerpt"] for item in evidence if item["kind"] == "catalog")
            try:
                report = self._check(article, doc, facts, catalog_text)
            except Exception:
                return review("CHECK_ERROR")
        else:
            if article_id is not None:
                try:
                    article = views.require_article(self.store, article_id)
                except ApiError:
                    return review("ARTICLE_NOT_FOUND")
                if article.get("outline_version_id"):
                    return review("OUTLINE_VERSION_REQUIRED")
            else:
                article = self._topic_article(topic)
                if not article["focus_keyword"]:
                    return review("MISSING_KEYWORD")
            article["style"] = {}  # shared structure does not depend on a selected writing voice
            if article.get("page_type") == "rewrite":
                source = article.get("source")
                if not source or source.get("url") != article.get("source_url"):
                    try:
                        read = SourceReader(self._settings).read(article.get("source_url") or "")
                    except SourceReadError:
                        return review("SOURCE_ERROR")
                    source = read["snapshot"] | {"url": article.get("source_url")}
                    article["source"] = source
                    if article["id"] > 0:
                        self.store.update_article(article["id"], source_json=json.dumps(source, ensure_ascii=False))
            if (article.get("page_type") == "rewrite" or article.get("research_mode")) and not article.get("research"):
                try:
                    research = ResearchService(self.store, self._settings).run(article)
                except (ResearchError, AttributeError):
                    return review("RESEARCH_ERROR")
                article["research"] = research
                if article["id"] > 0:
                    self.store.update_article(article["id"], research=research)
            try:
                brief, facts, catalog_text, cached, competitor_insights, evidence = self._context(
                    article, self._locked(article))
                answer = self.llm.json_call(
                    "outline", load_prompt("planner", task="outline"), cached,
                    "\n\n".join(filter(None, [self._question(article, brief, competitor_insights), self._evidence_packet(evidence, cached)])),
                    Outline, MAX_TOKENS,
                )
                drop_faq_sections(answer)
                ensure_conclusion(answer, article, reading_of(self.be, article))
                fill_faq(answer, article, reading_of(self.be, article))
                fill_ideas(answer, reading_of(self.be, article))
                fix_formats(answer)
                drop_false_counts(answer, article["focus_keyword"])
                fit_lengths(answer, style_of(article["style"])["targetWords"])
                fill_semantic(brief, answer)
                problem = self._outline_evidence_problem(answer, evidence)
                if problem:
                    return review(problem)
                requested_title = topic.get("chosenTitle", topic.get("chosen_title"))
                if not isinstance(requested_title, int) or not 0 <= requested_title < 3 or not answer.titles[requested_title].strip():
                    requested_title = next((i for i, value in enumerate(answer.titles) if value.strip()), 0)
                doc = self._doc(article, answer, brief, requested_title, evidence)
                report = self._check(article, doc, facts, catalog_text)
                if blocking(report) and fixable(report):
                    fixed = self.llm.json_call(
                        "outline-fix", load_prompt("planner", task="outline-fix"), cached,
                        "\n".join([self._question(article, brief, competitor_insights), self._evidence_packet(evidence, cached),
                                   tagged("du_lieu", json.dumps(doc["outline"], ensure_ascii=False)),
                                   tagged("loi", findings_text(fixable(report)))]),
                        Outline, MAX_TOKENS,
                    )
                    drop_faq_sections(fixed)
                    ensure_conclusion(fixed, article, reading_of(self.be, article))
                    fill_faq(fixed, article, reading_of(self.be, article))
                    fill_ideas(fixed, reading_of(self.be, article))
                    fix_formats(fixed)
                    drop_false_counts(fixed, article["focus_keyword"])
                    fit_lengths(fixed, style_of(article["style"])["targetWords"])
                    fill_semantic(brief, fixed)
                    problem = self._outline_evidence_problem(fixed, evidence)
                    if problem:
                        return review(problem, report)
                    chosen = doc["chosenTitle"] if fixed.titles[doc["chosenTitle"]].strip() else next(
                        (i for i, value in enumerate(fixed.titles) if value.strip()), 0
                    )
                    doc = self._doc(article, fixed, brief, chosen, evidence, doc["outline"])
                    report = self._check(article, doc, facts, catalog_text)
            except (LlmError, BeError, ApiError, ResearchError, ValueError, KeyError):
                return review("PREPARATION_ERROR")

        outline = Outline.model_validate(doc.get("outline", {}))
        if not outline.sections:
            return review("EMPTY_OUTLINE", report)
        if not isinstance(report, dict) or not isinstance(report.get("findings"), list):
            return review("CHECK_ERROR")
        missing = [
            item["id"] for item in (doc.get("brief") or {}).get("requiredIdeas", [])
            if item.get("id", "").startswith("Y") and item.get("id") not in {
                value for section in outline.sections for value in (section.covers or [])
            }
        ]
        reasons = []
        if missing:
            reasons.append("MISSING_REQUIRED_IDEAS")
        if blocking(report):
            reasons.append("BLOCKING_RULES")
        if not report.get("passed"):
            reasons.append("CHECK_FAILED")
        if reasons:
            return {"status": "needs_review", "snapshotId": None, "snapshot": None, "reasons": reasons, "report": report}

        targets = self._plan_outline_links(article, doc)
        try:
            snapshot = build_topic_snapshot(article, doc, evidence, targets, selected_version_id)
        except (TypeError, ValueError):
            return review("INVALID_SNAPSHOT", report)
        doc["snapshot"] = snapshot
        if article["id"] > 0 and not version:
            version_id = self._save(article, doc, report, "ai", "Đóng băng dữ liệu chủ đề", str(topic.get("createdBy", "writer")))
            snapshot = self.store.get_version(version_id)["content"]["snapshot"]
        try:
            snapshot = self.store.save_topic_snapshot(validate_topic_snapshot(snapshot))
        except (TypeError, ValueError):
            return review("INVALID_SNAPSHOT", report)
        return {"status": "ready", "snapshotId": snapshot["snapshotId"], "snapshot": snapshot, "reasons": [], "report": report}

    def generate(self, article_id: int, user: str) -> Iterator[str]:
        try:
            article = views.require_article(self.store, article_id)
            if article.get("page_type") == "rewrite" and (not article.get("source") or article.get("source_url") != article.get("source", {}).get("url")):
                yield event("status", {"message": "Đang đọc bài cũ…"})
                try:
                    source = SourceReader(self._settings).read(article.get("source_url") or "")
                    snapshot = source["snapshot"] | {"url": article.get("source_url")}
                    self.store.update_article(article_id, source_json=__import__("json").dumps(snapshot, ensure_ascii=False))
                    article = views.require_article(self.store, article_id)
                except SourceReadError as error:
                    raise ApiError(422, "SOURCE_ERROR", str(error)) from None
                article["source"] = snapshot
            if article.get("page_type") == "rewrite":
                yield event("status", {"message": "Đang tra cứu thông tin mới…"})
                if not article.get("research"):
                    data = ResearchService(self.store, self._settings).run(article)
                    self.store.update_article(article_id, research=data)
                    article = views.require_article(self.store, article_id)
            reading = reading_of(self.be, article)
            if article.get("research_mode") and not article.get("research"):
                yield event("status", {"message": "Đang tìm tài liệu trên web…"})
                data = ResearchService(self.store, self._settings).run(article)
                self.store.update_article(article_id, research=data)
                article = views.require_article(self.store, article_id)
            # The pages read for the keyword already say more, and looking again on the web costs as much as a whole outline.
            elif not article.get("research") and not reading and product_profile(self.be, article, self.store)["listed"] is False:
                yield event("status", {"message": "Sản phẩm chưa có trong danh mục, đang tìm tài liệu trên web…"})
                try:
                    data = ResearchService(self.store, self._settings).run(article)
                    self.store.update_article(article_id, research=data)
                    article = views.require_article(self.store, article_id)
                except ResearchError:
                    pass  # The article can still be written from general knowledge.
            yield event("status", {"message": "Đang gom dữ liệu cho bài"})
            previous = views.version_of(self.store, article["outline_version_id"])
            # Người đã lưu dàn ý thì bộ từ khóa trên thẻ là của họ; bản AI chưa ai đụng thì dựng lại.
            edited = previous["content"]["brief"]["keywordSet"] if previous and previous["author"] == "user" else None
            brief, facts, catalog_text, cached, competitor_insights, evidence = self._context(article, self._locked(article), edited)
            status = brief.pop("competitorStatus", None)
            if status:
                yield event("status", {"message": status})
            if not brief["references"]:
                yield event("status", {"message": "Chưa có tài liệu sản phẩm cho từ khóa này"})
            question = "\n\n".join(filter(None, [
                self._question(article, brief, competitor_insights),
                self._evidence_packet(evidence, cached),
            ]))
            yield event("status", {"message": "AI đang lập dàn ý"})
            prompt = load_prompt("planner", task="outline")
            # The repair below reads the same data, so it is part of what is kept between calls.
            shared = [*cached, question]
            try:
                answer = self.llm.json_call("outline", prompt, shared, "", Outline, MAX_TOKENS)
            except LlmError as error:
                if not cut_short(error):
                    raise
                yield event("status", {"message": "Dàn ý bị cắt vì quá dài, AI viết lại ngắn hơn"})
                answer = self.llm.json_call("outline", prompt, shared, SHORTER, Outline, MAX_TOKENS)
            drop_faq_sections(answer)
            ensure_conclusion(answer, article, reading)
            fill_faq(answer, article, reading)
            fill_ideas(answer, reading)
            fix_formats(answer)
            drop_false_counts(answer, article["focus_keyword"])
            fit_lengths(answer, style_of(article["style"])["targetWords"])
            fill_semantic(brief, answer)
            doc = self._doc(article, answer, brief, evidence=evidence)
            self._plan_outline_links(article, doc, previous["content"]["outline"] if previous else None)
            yield event("status", {"message": "Đang chấm rule"})
            report = self._check(article, doc, facts, catalog_text)
            self._save(article, doc, report, "ai", "AI lập dàn ý", user)
            problems = auto_fixable(report, AUTO_FIX_OUTLINE)
            if problems:
                yield event("status", {"message": "AI đang tự sửa dàn ý"})
                try:
                    repair_question = "\n\n".join([
                        tagged("du_lieu", json.dumps(doc["outline"], ensure_ascii=False)),
                        tagged("loi", findings_text(problems)),
                    ])
                    fixed = self.llm.json_call("outline-fix", load_prompt("planner", task="outline-fix"),
                                               shared, repair_question, Outline, MAX_TOKENS)
                    drop_faq_sections(fixed)
                    ensure_conclusion(fixed, article, reading)
                    fill_faq(fixed, article, reading)
                    fill_ideas(fixed, reading)
                    fix_formats(fixed)
                    drop_false_counts(fixed, article["focus_keyword"])
                    fit_lengths(fixed, style_of(article["style"])["targetWords"])
                    revised = self._doc(article, fixed, brief, evidence=evidence, previous_outline=doc["outline"])
                    self._plan_outline_links(article, revised, doc["outline"])
                    checked = self._check(article, revised, facts, catalog_text)
                    if not (finding_keys(checked, {"H", "B"}) - finding_keys(report, {"H", "B"})):
                        revised["autoFixed"] = summary = auto_fixed(report, checked)
                        if summary["count"]:
                            self._save(article, revised, checked, "ai", f"AI tự sửa dàn ý: {summary['count']} lỗi", user)
                except (LlmError, BeError):
                    yield event("status", {"message": "Không tự sửa được dàn ý, giữ bản AI lập"})
            self.store.update_article(article_id, status="outline_review")
            yield event("done", {"detail": dump(views.detail(self.store, article_id))})
        except (LlmError, BeError, ApiError, ResearchError) as error:
            yield event("error", {"message": str(error)})

    def fix(self, article_id: int, user: str) -> Iterator[str]:
        """Nút "Sửa lỗi bằng AI" (§6.3): một lần outline-fix trên các lỗi đang có, lưu thành phiên bản mới."""
        try:
            article = views.require_article(self.store, article_id)
            version = current_outline(self.store, article)
            doc = version["content"]
            problems = fixable(version["report"] or {"findings": []})
            if not problems:
                raise ApiError(409, "NOTHING_TO_FIX", "Không có lỗi nào cần AI sửa")
            evidence = verified_evidence_records(doc.get("evidence", []))
            brief, facts, catalog_text, cached, competitor_insights, _ = self._context(
                article, doc["brief"]["lockedHeadings"], doc["brief"]["keywordSet"], evidence)
            status = brief.pop("competitorStatus", None)
            if status:
                yield event("status", {"message": status})
            yield event("status", {"message": "AI đang sửa lỗi dàn ý"})
            question = "\n".join([
                self._question(article, brief, competitor_insights),
                self._evidence_packet(evidence, cached),
                tagged("du_lieu", json.dumps(doc["outline"], ensure_ascii=False)),
                tagged("loi", findings_text(problems)),
            ])
            answer = self.llm.json_call("outline-fix", load_prompt("planner", task="outline-fix"), cached, question, Outline, MAX_TOKENS)
            drop_faq_sections(answer)
            fill_semantic(brief, answer)
            fixed = self._doc(article, answer, brief, doc["chosenTitle"], evidence, doc["outline"])
            self._plan_outline_links(article, fixed, doc["outline"])
            yield event("status", {"message": "Đang chấm rule"})
            report = self._check(article, fixed, facts, catalog_text)
            self._save(article, fixed, report, "ai", "AI sửa lỗi dàn ý", user)
            yield event("done", {"detail": dump(views.detail(self.store, article_id))})
        except (LlmError, BeError, ApiError) as error:
            yield event("error", {"message": str(error)})

    def save(self, article_id: int, doc: OutlineDoc, user: str) -> dict:
        article = views.require_article(self.store, article_id)
        previous = views.version_of(self.store, article["outline_version_id"])
        incoming = dump(doc)
        previous_evidence = verified_evidence_records(
            previous["content"].get("evidence", []) if previous else evidence_snapshot(article)
        )
        allowed_evidence = {item["id"]: item for item in previous_evidence}
        for item in incoming.get("evidence", []):
            try:
                candidate = verified_evidence_records([item])
            except (TypeError, ValueError):
                candidate = []
            if not candidate or allowed_evidence.get(candidate[0]["id"]) != candidate[0]:
                raise ApiError(422, "UNKNOWN_EVIDENCE", "Dàn ý chứa chứng cứ không thuộc snapshot đã đọc")
        allowed_ids = set(allowed_evidence)
        previous_sections = previous["content"]["outline"]["sections"] if previous else []
        allowed_targets = {
            target["targetId"]: target for section in previous_sections
            for target in section.get("linkTargets", [])
        }
        for section in incoming["outline"]["sections"]:
            section.pop("linkTargetIds", None)
            source_ids = section.get("sourceIds") or []
            if not isinstance(source_ids, list) or any(not isinstance(value, str) or value not in allowed_ids for value in source_ids):
                raise ApiError(422, "UNKNOWN_EVIDENCE", "Mục dàn ý tham chiếu chứng cứ không thuộc snapshot")
            section["sourceIds"] = list(dict.fromkeys(source_ids))
            if any(allowed_targets.get(target["targetId"]) != target and not self._addable(target)
                   for target in section.get("linkTargets", [])):
                raise ApiError(422, "UNKNOWN_LINK_TARGET", "Trang đích không thuộc dàn ý đã lưu")
        incoming["evidence"] = previous_evidence
        headings = [s["heading"] for s in incoming["outline"]["sections"]]
        locked = self._locked(article)
        if previous:
            before = {s["heading"] for s in previous["content"]["outline"]["sections"]}
            # G-07: headings the user wrote or edited must survive later AI rewrites.
            locked = locked + [h for h in headings if h not in before]
        locked = [h for h in dict.fromkeys(locked) if h in headings]
        brief, facts, catalog_text, _, _, _ = self._context(
            article, locked, incoming["brief"]["keywordSet"], previous_evidence)
        saved = {"outline": incoming["outline"] | {"focusKeyword": article["focus_keyword"]}, "chosenTitle": incoming["chosenTitle"], "brief": brief, "evidence": previous_evidence}
        report = self._check(article, saved, facts, catalog_text)
        version = self._save(article, saved, report, "user", "Người sửa dàn ý", user)
        updated = {t["targetId"]: t for s in saved["outline"]["sections"] for t in s.get("linkTargets", [])}
        if updated != allowed_targets:
            self.store.update_article(article_id, idea_links=list(updated.values()))
        return {"versionId": version, "report": report}

    def ai_edit(self, article_id: int, instruction: str, index: int | None) -> dict:
        """A proposal only: nothing is saved until the user accepts it."""
        article = views.require_article(self.store, article_id)
        doc = current_outline(self.store, article)["content"]
        sections = doc["outline"]["sections"]
        if index is not None and not 0 <= index < len(sections):
            raise ApiError(400, "BAD_SECTION", "Không có mục này")
        evidence = verified_evidence_records(doc.get("evidence", []))
        brief, facts, catalog_text, cached, competitor_insights, _ = self._context(
            article, doc["brief"]["lockedHeadings"], doc["brief"]["keywordSet"], evidence)
        parts = [self._question(article, brief, competitor_insights), self._evidence_packet(evidence, cached)]
        if index is None:
            parts.append(tagged("du_lieu", json.dumps(doc["outline"], ensure_ascii=False)))
        else:
            parts.append(tagged("du_lieu", "Các mục của bài:\n" + "\n".join(s["heading"] for s in sections)))
            parts.append(tagged("du_lieu", "Chỉ sửa mục này và trả lại đúng mục này:\n" + json.dumps(sections[index], ensure_ascii=False)))
        parts.append(tagged("yeu_cau", instruction))
        prompt = load_prompt("planner", task="outline-edit")
        if index is None:
            answer = self.llm.json_call("outline-edit", prompt, cached, "\n".join(parts), Outline, MAX_TOKENS)
            drop_faq_sections(answer)
            proposal = self._doc(article, answer, brief, doc["chosenTitle"], evidence, doc["outline"])
            self._plan_outline_links(article, proposal, doc["outline"], add_new=False)
        else:
            answer = self.llm.json_call("outline-edit-section", prompt, cached, "\n".join(parts), OutlineSection, 1500)
            edited_section = dump(answer)
            edited_section.pop("linkTargets", None)
            edited_section.pop("linkTargetIds", None)
            if "linkTargets" in sections[index]:
                edited_section["linkTargets"] = sections[index]["linkTargets"]
            edited_section["sourceIds"] = [
                value for value in sections[index].get("sourceIds", [])
                if value in {item["id"] for item in evidence}
            ]
            if re.search(r"liên kết|\blink\b", instruction, re.IGNORECASE):
                self._add_section_links(article, edited_section, sections[:index] + sections[index + 1:], evidence)
            changed = sections[:index] + [edited_section] + sections[index + 1:]
            proposal = {"outline": doc["outline"] | {"sections": changed}, "chosenTitle": doc["chosenTitle"], "brief": brief, "evidence": evidence}
        return {"proposal": proposal, "report": self._check(article, proposal, facts, catalog_text)}

    def chat(self, article_id: int, message: str, history: list[dict], index: int | None = None) -> dict:
        """Conversational outline assistant: natural Q&A + partial-patch edits (titles, h1, meta, slug, sections, faq)."""
        article = views.require_article(self.store, article_id)
        doc = current_outline(self.store, article)["content"]
        sections = doc["outline"]["sections"]
        if index is not None and not 0 <= index < len(sections):
            raise ApiError(400, "BAD_SECTION", "Không có mục này")
        evidence = verified_evidence_records(doc.get("evidence", []))
        brief, facts, catalog_text, _cached, _competitor_insights, _ = self._context(
            article, doc["brief"]["lockedHeadings"], doc["brief"]["keywordSet"], evidence)
        clean_sections = [
            {k: v for k, v in s.items() if k not in ("linkTargets", "linkTargetIds")}
            for s in sections
        ]
        article_meta = {
            "focusKeyword": article.get("focusKeyword", ""),
            "secondaryKeywords": article.get("secondaryKeywords", [])[:15],
            "intent": article.get("intent", ""),
            "intents": article.get("intents") or [],
            "pageType": article.get("pageType", ""),
            "chosenTitleIndex": doc["chosenTitle"],
        }
        outline_snapshot = {**doc["outline"], "sections": clean_sections}
        parts = [
            tagged("thong_tin_bai", json.dumps(article_meta, ensure_ascii=False)),
            tagged("dan_y_hien_tai", json.dumps(outline_snapshot, ensure_ascii=False)),
        ]
        report_findings = (current_outline(self.store, article).get("report") or {}).get("findings") or []
        if report_findings:
            compact_findings = [
                {"ruleId": f.get("ruleId"), "level": f.get("level"), "quote": f.get("quote"), "message": f.get("message")}
                for f in report_findings[:25]
            ]
            parts.append(tagged("loi_hien_tai", json.dumps(compact_findings, ensure_ascii=False)))
        if index is not None:
            parts.append(tagged("pham_vi", f"Người dùng đang chọn tập trung vào mục số {index + 1} (index={index}): {sections[index]['heading']}"))
        if history:
            recent = history[-10:]
            rendered_history = "\n".join(
                f"{'Người dùng' if turn['role'] == 'user' else 'Trợ lý'}: {turn['content']}"
                for turn in recent
            )
            parts.append(tagged("lich_su_chat", rendered_history))
        parts.append(tagged("yeu_cau", message))
        prompt = load_prompt("outline-chat")
        answer = self.llm.json_call("outline-chat", prompt, [], "\n".join(parts), OutlineChatModelOutput, 2200)
        reply = answer.reply.strip()
        patch = answer.patch
        has_changes = patch is not None and any(
            getattr(patch, field) is not None
            for field in ("titles", "h1", "meta", "slug", "section_updates", "sections", "faq")
        )
        if not has_changes or patch is None:
            return {
                "reply": reply or "Mình đã xem dàn ý — bạn muốn mình góp ý hay sửa cụ thể phần nào?",
                "proposal": None,
                "report": None,
            }
        merged_outline_dict = {**doc["outline"], "sections": list(clean_sections)}
        if patch.titles is not None:
            merged_outline_dict["titles"] = list(patch.titles)
        if patch.h1 is not None:
            merged_outline_dict["h1"] = patch.h1
        if patch.meta is not None:
            merged_outline_dict["meta"] = patch.meta
        if patch.slug is not None:
            merged_outline_dict["slug"] = patch.slug
        if patch.section_updates:
            updated_sections = list(merged_outline_dict["sections"])
            for item in patch.section_updates:
                if 0 <= item.index < len(updated_sections):
                    updated_sections[item.index] = dump(item.section)
            merged_outline_dict["sections"] = updated_sections
        elif patch.sections is not None:
            wants_trim = bool(re.search(r"xóa|xoá|bỏ|gộp|rút gọn|cắt bớt|giảm", message, re.IGNORECASE))
            if len(patch.sections) == 1 and len(clean_sections) > 1 and not wants_trim:
                target_idx = index if index is not None else 0
                updated_sections = list(clean_sections)
                updated_sections[target_idx] = dump(patch.sections[0])
                merged_outline_dict["sections"] = updated_sections
            else:
                merged_outline_dict["sections"] = [dump(s) for s in patch.sections]
        if patch.faq is not None:
            merged_outline_dict["faq"] = list(patch.faq)
        merged_outline = Outline.model_validate(merged_outline_dict)
        drop_faq_sections(merged_outline)
        proposal = self._doc(article, merged_outline, brief, doc["chosenTitle"], evidence, doc["outline"])
        self._plan_outline_links(article, proposal, doc["outline"], add_new=False)
        return {
            "reply": reply or "Mình đã sửa các phần bạn yêu cầu, bạn xem trước rồi bấm Áp dụng nhé.",
            "proposal": proposal,
            "report": self._check(article, proposal, facts, catalog_text),
        }

    def check(self, article_id: int, judge: bool) -> dict:
        article = views.require_article(self.store, article_id)
        version = current_outline(self.store, article)
        evidence = verified_evidence_records(version["content"].get("evidence", []))
        brief, facts, catalog_text, _, _, _ = self._context(
            article, version["content"]["brief"]["lockedHeadings"], evidence=evidence)
        report = self._check(article, version["content"], facts, catalog_text, judge)
        self.store.set_report(version["id"], report)
        return report

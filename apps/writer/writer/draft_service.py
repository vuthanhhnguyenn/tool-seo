"""Bước 11 (đặc tả §6.4): các phần của bài được viết song song, chấm bằng code rồi lưu."""

import json
import logging
import queue
import re
import threading
import time
from collections import Counter
from collections.abc import Iterator, Sequence
from concurrent.futures import ThreadPoolExecutor
from contextvars import copy_context
from dataclasses import replace

from pydantic import BaseModel

from writer import views
from writer.autofix import auto_fixed
from writer.outline_service import findings_text
from writer.be_client import BeClient, BeError
from writer.voice_cleanup import clean_voice
from writer.evaluation import assess
from writer.brief import reference
from writer.complete import MIN_INTERNAL, CompleteEdits, add_reading_line, apply_complete, complete_packet, focus_uses, missing_focus
from writer.context import excerpt_once, intents_of, render_reference, request_data, safe, tagged
from writer.errors import ApiError
from writer.factcheck import apply_factcheck, factcheck_packet, measures
from writer.llm import Llm, LlmError, LlmIncomplete
from writer.images.ideas import suggest_ideas
from writer.links import Target, _bare, deterministic_picks, strong_internal, page_name
from writer.models import DraftLink, ReviewEdit, ReviewEdits
from writer.reading import reading_facts, reading_of, reading_packet, reading_text
from writer.refine import apply_edits
from writer.outline_service import current_outline, dump
from writer.outside import add_outside_link, external_targets
from writer.parts import INTRO, Part, assemble, clean_text, ends_midway, heading_of, make_part, other_headings, page_titles, parts_of, spelled_figures
from writer.prompts import load_prompt, writing_rule_packet
from writer.site_pages import SitePages
from writer.sse import event
from writer.store import Store
from writer.style import style_of

WRITABLE = ("writing", "draft", "approved")
FAQ = "faq"
INTRO_WORDS = 90
# Chờ trước khi thử lại một phần gọi AI không được.
RETRY_WAIT = 2.0
THIN_SECTION = re.compile(r"Mục dài (\d+) từ, dự kiến (\d+)")
# Mục dài hơn dự kiến từng này thì đáng gọi AI rút lại; dưới mức đó người đọc không thấy khác.
MIN_INTRO_WORDS = 20
LONG_SECTION, LONG_EXTRA_WORDS, LONG_ARTICLE, MAX_TRIMS = 1.3, 40, 1.15, 5
MISSING_FACT = re.compile(r"\[CẦN BỔ SUNG[^\]]*\]", re.IGNORECASE)
FAQ_DUPLICATE_ANSWER = "Câu trả lời FAQ lặp lại nội dung thân bài"
THIN_SECTION_INSTRUCTION = (
    "Mục quá ngắn và chưa trả lời heading; trả lời thẳng heading trong 2 câu đầu bằng dữ kiện có trong tài liệu; "
    "nếu tài liệu không đủ để trả lời, viết ngắn và nói rõ điều kiện chọn, không lặp định nghĩa."
)


class FaqAnswers(BaseModel):
    answers: list[str]


def current_draft(store: Store, article: dict) -> dict:
    version = views.version_of(store, article["draft_version_id"])
    if not version:
        raise ApiError(409, "NO_DRAFT", "Bài chưa được viết")
    return version


def require_writable(article: dict) -> None:
    if article["status"] not in WRITABLE:
        raise ApiError(409, "OUTLINE_NOT_APPROVED", "Hãy duyệt dàn ý trước khi viết")


def new_snapshot_blockers(snapshot: dict | None, before: dict, after: dict,
                          before_report: dict, after_report: dict) -> bool:
    if not snapshot:
        return False

    def blockers(content: dict, report: dict) -> set[tuple]:
        return {
            (reason["code"], reason.get("sectionId"), reason.get("quote"))
            for reason in assess(content, snapshot, report)["reasons"]
            if reason["blocking"] and reason["code"] != "rule_blocking"
        }

    return bool(blockers(after, after_report) - blockers(before, before_report))


def _new_blockers(before: dict, after: dict) -> bool:
    def issues(report: dict) -> Counter:
        return Counter(
            (f["ruleId"], f.get("quote"), f.get("message"), (f.get("target") or {}).get("index"))
            for f in report.get("findings", []) if f["level"] in ("H", "B")
        )
    return bool(issues(after) - issues(before))


def _target_key(target: dict | None) -> str | None:
    return json.dumps(target, ensure_ascii=False, sort_keys=True) if target else None


def same_finding(finding: dict, rule_id: str, quote: str | None, target: dict | None = None) -> bool:
    if finding["ruleId"] != rule_id or (finding.get("quote") or "") != (quote or ""):
        return False
    return target is None or _target_key(finding.get("target")) == _target_key(target)


def skipped(
    finding: dict,
    skips: list[dict],
    version_id: int | None = None,
    report_findings: list[dict] | None = None,
) -> bool:
    all_findings = report_findings or [finding]
    for skip in skips:
        if skip["ruleId"] != finding["ruleId"] or (skip.get("quote") or "") != (finding.get("quote") or ""):
            continue
        matches = [
            candidate for candidate in all_findings
            if candidate["ruleId"] == skip["ruleId"]
            and (candidate.get("quote") or "") == (skip.get("quote") or "")
        ]
        skip_target = skip.get("target")
        if skip_target:
            exact = [
                candidate for candidate in matches
                if _target_key(candidate.get("target")) == _target_key(skip_target)
            ]
            if exact:
                if _target_key(finding.get("target")) == _target_key(skip_target):
                    return True
                continue
            context = skip_target.get("context") or {}
            reanchored = [
                candidate for candidate in matches
                if candidate.get("target")
                and candidate["target"].get("field") == skip_target.get("field")
                and candidate["target"].get("context") == context
            ]
            if len(reanchored) == 1:
                if _target_key(finding.get("target")) == _target_key(reanchored[0].get("target")):
                    return True
            continue
        skip_version = skip.get("draftVersionId")
        if skip_version is not None and version_id is not None and skip_version != version_id:
            continue
        # A legacy skip has no location. It can carry forward only when the current
        # report contains one matching occurrence; duplicates require a new decision.
        if len(matches) == 1 and _target_key(matches[0].get("target")) == _target_key(finding.get("target")):
            return True
    return False


FORMATS = {
    "bang": "bảng (markdown), mỗi hàng một loại, cột là tiêu chí so sánh",
    "danh_sach": "danh sách gạch đầu dòng, mỗi ý một dòng",
    "cac_buoc": "các bước đánh số theo thứ tự thao tác",
}


def _several_intents(doc: dict) -> bool:
    brief = doc.get("brief") or {}
    return bool(brief) and len(intents_of(brief)) > 1


def _scope(section: dict, tag_intent: bool = False) -> str:
    covers = "; ".join(section.get("mustCover") or [])
    intent = f" [{section['intent']}]" if tag_intent and section.get("intent") else ""
    return f"- {section['heading']}{intent}: {section.get('angle') or section.get('goal', '')}" + (f" ({covers})" if covers else "")


def _written_block(written: Sequence[tuple[str, str]]) -> list[str]:
    """Chữ của các mục đã viết, để mục sau đọc và không nhắc lại."""
    return ["Các mục đã viết (đọc để không nhắc lại, dùng đúng tên gọi đã dùng):",
            *[f"## {heading}\n{text}" for heading, text in written]]


def _focus_line(doc: dict, index: int) -> list[str]:
    """Phần từ khóa chính của mục này, để cả bài đủ mật độ mà không mục nào bị nhồi."""
    focus, sections = doc["outline"].get("focusKeyword") or "", doc["outline"]["sections"]
    uses = focus_uses(focus, sum(s.get("targetWords") or 0 for s in sections), len(sections))[index]
    return [f'Từ khóa chính trong mục này: viết nguyên văn "{focus}" khoảng {uses} lần, mỗi lần ở một đoạn khác nhau'] if uses else []


def digits_note(spelled: str) -> str:
    return (f'\n\nBản trước viết số thành chữ ("{spelled}") nên khó đọc và dễ sai. Viết lại mục này, chép mọi số, '
            'phần trăm, ngày tháng, năm và số hiệu văn bản bằng chữ số đúng như trong "Phải nói", ví dụ 60%, 12/8/2026, năm 2030.')


def section_packet(doc: dict, index: int, written: Sequence[tuple[str, str]] = (), shared: Sequence[str] = (),
                   pages: dict[str, str] | None = None) -> str:
    """Việc của riêng một phần, kèm phạm vi các mục khác để không viết lấn."""
    sections = doc["outline"]["sections"]
    several = _several_intents(doc)
    others = [_scope(s, several) for i, s in enumerate(sections) if i != index]
    where = ""
    if all(any(safe(scope) in block for block in shared) for scope in others):
        # The whole plan stands in the shared blocks: the names are enough to find each section there.
        others = [f"- {s['heading']}" for i, s in enumerate(sections) if i != index]
        where = " (phạm vi từng mục ở <dan_y>)"
    seen = _written_block(written) if written else []
    if index == INTRO:
        main = [f"Ý định chính của bài: {intents_of(doc['brief'])[0]}"] if several else []
        lines = ["Viết: Mở bài.", *main, *seen, f"Các mục phía sau đã lo, không viết trước{where}:", *others]
        return tagged("du_lieu", "\n".join(lines))
    s = sections[index]
    children = []
    if s.get("level", 2) == 2:
        for following in sections[index + 1:]:
            if following.get("level", 2) != 3:
                break
            children.append(following["heading"])
    snapshot = doc.get("snapshot") or {}
    frozen_sections = snapshot.get("sections") or []
    frozen = frozen_sections[index] if index < len(frozen_sections) else None
    sources = set((frozen or {}).get("evidenceIds") or []) if frozen is not None else set(s.get("sourceIds") or [])
    evidence = snapshot.get("evidence", []) if frozen is not None else doc.get("evidence", [])
    position = "đầu" if index == 0 else "cuối" if index == len(sections) - 1 else "giữa"
    lines = [
        f"Viết mục: {s['heading']}",
        f"Vị trí trong bài: {position}",
        f"Mục này trả lời: {s.get('angle') or s.get('goal', '')}",
        *([f"Ngay sau là các mục con H3 ({'; '.join(children)}): chỉ viết đúng một đoạn dẫn 40–80 từ trả lời chung "
           "cho heading và nói các mục con khác nhau ở điểm nào; không viết trước nội dung của chúng, "
           "không dùng bảng hay danh sách trừ khi có dòng dạng trình bày."] if children else []),
        *([f"Ý định của mục này: {s['intent']}"] if several and s.get("intent") else []),
        *([f"Dạng trình bày: {FORMATS[s['format']]}"] if s.get("format") in FORMATS else []),
        *(["Mục khác biệt: viết kỹ nhất, góc riêng, không diễn đạt lại bài đối thủ"] if s.get("differentiator") else []),
        "Phải nói:",
        *[f"- {idea}" for idea in s.get("mustCover") or []],
        *(["Số, phần trăm, ngày tháng và số hiệu ở trên chép nguyên bằng chữ số, không đổi thành chữ."]
          if re.search(r"\d", " ".join(s.get("mustCover") or [])) else []),
        *_focus_line(doc, index),
        f"Từ khóa phụ dùng khi phù hợp: {'; '.join(s.get('secondary') or []) or '(không có)'}",
        f"Cụm gợi ý, ưu tiên cách nói tự nhiên: {'; '.join(s.get('terms') or []) or '(không có)'}",
        *[f'{"Sản phẩm của Hupuna" if t["kind"] == "product" else "Trang của website"} hợp với mục này: "{page_name(t["title"])}". '
          f'{"Trong một câu nói về lúc người đọc cần tới món này" if t["kind"] == "product" else "Trong một câu đang nói đúng ý đó"}, dùng một lần một cụm '
          '3 đến 7 từ chép liền nhau từ tên trang, không trùng y hệt từ khóa chính, để gắn link. Không viết "xem thêm", '
          '"bài viết", không chèn URL, không đặt tên trang trong ngoặc vuông. Không có câu hợp thì bỏ qua.'
          for t in s.get("linkTargets") or [] if t.get("kind") != "external"],
        *[f'Trang "{page_name(t["title"])}" đang viết như sau; nói về trang hay món đó thì chỉ dùng điều có ở đây, không viết trái, '
          f'không chép nguyên câu, không thêm lời khen:\n{notes}'
          for t in s.get("linkTargets") or [] if (notes := (pages or {}).get(t["url"]))],
        *[f"Chứng cứ cho mục [{e['id']}]: {excerpt_once(e, shared)}" for e in evidence if e["id"] in sources],
        f"Độ dài: khoảng {s['targetWords']} từ, nhiều nhất {round(s['targetWords'] * 1.2)} từ",
        f"Thông tin còn thiếu (bỏ qua, không nhắc; chỉ ghi [CẦN BỔ SUNG: <gì>] khi thiếu nó thì không trả lời được heading): {'; '.join(s.get('needsData') or []) or '(không có)'}",
        *seen,
        f"Các mục khác đã lo, không viết lại{where}:",
        *others,
    ]
    return tagged("du_lieu", "\n".join(lines))


def keyword_opens(intro: str, keyword: str) -> bool:
    """Đoạn đầu của mở bài có từ khóa chính, không kể dấu và chữ hoa."""
    flat = lambda text: f" {' '.join(re.findall(r'\w+', _bare(text)))} "
    return flat(keyword) in flat(intro.strip().split("\n\n")[0])


def shorter_and_whole(old: str, new: str, target: int, phrases: Sequence[str]) -> bool:
    """Bản rút gọn dùng được: ngắn hơn hẳn, chưa cụt, còn bảng và từ khóa, không có số đo lạ và không bỏ nửa số đo."""
    before, after = len(old.split()), len(new.split())
    if not target * 0.6 <= after <= before * 0.9:
        return False
    if ("\n|" in f"\n{old}") != ("\n|" in f"\n{new}"):
        return False
    low_old, low_new = old.casefold(), new.casefold()
    if any(p.strip() and p.casefold() in low_old and p.casefold() not in low_new for p in phrases):
        return False
    had, has = measures(old), measures(new)
    return has.keys() <= had.keys() and len(has) * 2 >= len(had)


AUTO_FIX_DRAFT = {"WR-08", "WR-10", "WR-14", "WR-23", "WR-34", "WR-35", "WR-41", "WR-44", "WR-45", "WR-48",
                  "WR-73", "WR-74", "WR-75", "WR-76", "WR-77", "WR-78", "WR-80", "WR-81", "WR-83", "WR-84",
                  "WR-88", "WR-90"}
# Lỗi chặn duyệt nhưng AI tự sửa được bằng cách viết lại hoặc bỏ câu: chuyện nội bộ lọt vào bài.
AUTO_FIX_BLOCKERS = {"G-20", "WR-87"}


def auto_fix_findings(report: dict) -> list[dict]:
    return [f for f in report["findings"]
            if f["ruleId"] in AUTO_FIX_BLOCKERS or (f["level"] == "W" and f["ruleId"] in AUTO_FIX_DRAFT)]


def invalid_measurement_quotes(findings: Sequence[dict]) -> tuple[str, ...]:
    return tuple(f["quote"] for f in findings if f["ruleId"] == "WR-80" and f.get("quote"))


def warning_quotes(findings: Sequence[dict], rule_id: str) -> set[str]:
    return {f["quote"] for f in findings if f["ruleId"] == rule_id and f.get("quote")}


def refine_faq(faq: list[dict], remove: list[str], findings: Sequence[dict]) -> list[dict]:
    counts = Counter(item["question"] for item in faq)
    flagged = {f["quote"] for f in findings if f["ruleId"] == "WR-84"
               and f["message"] == FAQ_DUPLICATE_ANSWER and f.get("quote")}.intersection(remove)
    flagged = {question for question in flagged if counts[question] == 1}
    return [item for item in faq
            if item["question"] not in flagged or MISSING_FACT.search(item["answer"])]


def refine_protected(doc: dict) -> dict[int, list[str]]:
    evidence = {item["id"]: item["excerpt"] for item in doc.get("evidence", [])}
    return {
        i: [*(section.get("secondary") or []),
            *(evidence[source_id] for source_id in (section.get("sourceIds") or []) if source_id in evidence)]
        for i, section in enumerate(doc["outline"]["sections"])
    }


def refine_packet(doc: dict, parts: list[Part], findings: Sequence[dict], faq: Sequence[dict] = (), shared: Sequence[str] = ()) -> str:
    sections = doc["outline"]["sections"]
    blocks = []
    for p in parts:
        if p.index == INTRO:
            blocks.append(f"[mục -1] Mở bài (đang {len(p.text.split())} từ)\n{p.text}")
        else:
            s = sections[p.index]
            blocks.append(f"[mục {p.index}] {s['heading']} (dự kiến {s['targetWords']} từ, đang {len(p.text.split())} từ)\n{p.text}")
    evidence = {e["id"]: excerpt_once(e, shared) for e in doc.get("evidence", [])}
    for index, section in enumerate(sections):
        for source_id in section.get("sourceIds") or []:
            if source_id in evidence:
                blocks.append(f"Chứng cứ mục {index} [{source_id}]: {evidence[source_id]}")
    duplicate_questions = warning_quotes(findings, "WR-84")
    blocks.extend(f"FAQ cần so với thân bài:\n{item['question']}\n{item['answer']}"
                  for item in faq if item["question"] in duplicate_questions)
    data = tagged("du_lieu", "\n\n".join(blocks))
    if findings:
        data += "\n\n" + tagged("loi", findings_text(findings))
    return data


class DraftService:
    def __init__(self, store: Store, be: BeClient, llm: Llm, concurrency: int = 4, knowledge_dir: str = "./data/knowledge", cluster: int = 2,
                 refine: bool = True, external_links: str = "[]", site_url: str = "https://hupuna.com"):
        self.store, self.be, self.llm = store, be, llm
        self.pages = SitePages(be, site_url)
        self.external_links = external_links
        self.knowledge_dir = knowledge_dir
        self.concurrency = max(1, concurrency)
        self.cluster = max(1, cluster)
        self.refine = refine
        self._reading_texts: dict[int, tuple[float, str]] = {}

    def approve_outline(self, article_id: int) -> None:
        article = views.require_article(self.store, article_id)
        version = current_outline(self.store, article)
        findings = (version["report"] or {"findings": []})["findings"]
        if any(
            f["level"] == "H"
            and not skipped(f, article["skips"], article["outline_version_id"], findings)
            for f in findings
        ):
            raise ApiError(409, "OUTLINE_BLOCKED", "Dàn ý còn lỗi mức H, hãy sửa hoặc cho qua trước")
        self.store.update_article(
            article_id, status="writing", approved_version_id=None, outline_approval_version_id=version["id"],
        )

    def _references(self, article: dict, doc: dict) -> tuple[list[dict], str, str]:
        """Tài liệu sản phẩm tham khảo, văn bản của chúng cho bộ rule, và dữ kiện mức 3."""
        snapshot = doc.get("snapshot")
        if snapshot is not None:
            evidence = snapshot["evidence"]
            catalog = [{"name": item["title"], "text": item["excerpt"]}
                       for item in evidence if item["kind"] == "catalog"]
            facts = "\n".join(item["excerpt"] for item in evidence if item["kind"] == "company")
            return catalog, "\n".join(item["text"] for item in catalog), facts
        return reference(self.be, article, self.knowledge_dir, self.store)

    def _cached(self, article: dict, doc: dict) -> list[str]:
        """Phần giống nhau ở mọi lần gọi của một bài, để được cache."""
        catalog, _, facts = self._references(article, doc)
        outline = doc["outline"]
        plan = [f"Người đọc: {outline.get('reader') or '(không nêu)'}",
                f"Bài cần đạt: {outline.get('articleGoal') or '(không nêu)'}",
                *[_scope(s, _several_intents(doc)) for s in outline["sections"]]]
        return [
            f"<tham_khao>\n{render_reference(catalog)}\n</tham_khao>",
            f"<thong_tin_hupuna>\n{safe(facts)}\n</thong_tin_hupuna>",
            *reading_packet(reading_of(self.be, article)),
            tagged("dan_y", "\n".join(plan)),
            request_data(article, doc["brief"]),
            *writing_rule_packet(self.be, "article"),
        ]

    def _context(self, article_id: int):
        article = views.require_article(self.store, article_id)
        require_writable(article)
        doc = current_outline(self.store, article)["content"]
        return article, doc, self._cached(article, doc)

    def page_notes(self, doc: dict, index: int | None = None) -> dict[str, str]:
        """Nội dung thật của các trang Hupuna mà một mục (hoặc cả bài) sẽ link tới."""
        if index == INTRO:
            return {}
        sections = doc["outline"]["sections"]
        found = {t["url"]: self.pages.notes(t) for s in (sections if index is None else [sections[index]])
                 for t in s.get("linkTargets") or [] if t.get("kind") != "external"}
        return {url: notes for url, notes in found.items() if notes}

    def _reading_text(self, article: dict) -> str:
        """Chữ của các nguồn đã đọc, chỉ để ghi chú số nào có nguồn. Một lượt viết chấm nhiều lần nên nhớ lại 10 phút."""
        run_id = article.get("competitor_run_id")
        if not run_id:
            return ""
        known = self._reading_texts.get(run_id)
        if not known or time.monotonic() - known[0] > 600:
            if len(self._reading_texts) >= 50:
                self._reading_texts.clear()
            known = self._reading_texts[run_id] = (time.monotonic(), reading_text(reading_of(self.be, article)))
        return known[1]

    def check(self, article: dict, doc: dict, draft_doc: dict, judge: bool = False) -> dict:
        _, catalog_text, facts = self._references(article, doc)
        keywords = doc["brief"].get("keywordSet") or {}
        # Asked means asked: without forcing, code findings keep the judge away and its findings cannot be compared.
        report = self.be.check_article({
            "draft": draft_doc["draft"], "outline": doc["outline"],
            "faq": draft_doc.get("faq", []),
            "facts": facts, "catalogText": catalog_text, "readingText": "\n".join([self._reading_text(article), *self.page_notes(doc).values()]).strip(),
            "terms": [s.get("terms") or [] for s in doc["outline"]["sections"]],
            "longTail": [k["keyword"] for k in keywords.get("longTail", [])],
            "links": draft_doc.get("links", []),
            "competitorTexts": [
                item if isinstance(item, str) else item.get("text", "")
                for item in (doc.get("snapshot") or {}).get("competitorTexts", [])
                if isinstance(item, (str, dict))
            ],
            "useJudge": judge, "forceJudge": judge,
            "pageType": article.get("page_type"),
        })
        # The rules judge the words that are there; an article with empty parts has not passed.
        return {**report, "passed": False} if draft_doc.get("incomplete") else report

    def _request(self, doc: dict, index: int) -> tuple[str, int]:
        """Tên việc và giới hạn token của một phần."""
        if index == INTRO:
            return "intro", INTRO_WORDS * 3 + 300
        return "section", doc["outline"]["sections"][index]["targetWords"] * 3 + 300

    def _fix_question(self, doc: dict, current: Part, findings: list[dict], shared: Sequence[str] = ()) -> str:
        return "\n".join([
            section_packet(doc, current.index, shared=shared, pages=self.page_notes(doc, current.index)),
            tagged("du_lieu", "Nội dung hiện tại:\n" + current.text),
            tagged("loi", findings_text(findings)),
        ])

    def _rewrite(self, doc: dict, index: int, cached: list[str], question: str,
                 task: str = "section-fix", prompt_task: str | None = None) -> Part | None:
        """One section rewrite outside the streaming loop. None when nothing could be written."""
        limit = self._request(doc, index)[1]
        raw, complete = "", True
        try:
            for chunk in self.llm.stream_text(task, load_prompt("writer", task=prompt_task or task), cached, question, limit):
                raw += chunk
        except LlmIncomplete:
            complete = False
        except LlmError:
            return None
        return make_part(index, raw, complete, other_headings(doc, index), page_titles(doc, index))

    def _fill_thin_sections(self, article: dict, doc: dict, ordered: list[Part], faq: list[dict],
                            report: dict, cached: list[str]) -> tuple[list[Part], dict]:
        candidates: dict[int, tuple[str, int]] = {}
        for finding in report["findings"]:
            if finding["ruleId"] != "WR-03":
                continue
            length = THIN_SECTION.search(finding["message"])
            if not length or int(length[1]) * 5 >= 3 * int(length[2]):
                continue
            heading = finding.get("quote")
            positions = [i for i, part in enumerate(ordered)
                         if part.index != INTRO and heading_of(doc, part.index) == heading]
            if len(positions) == 1:
                candidates[positions[0]] = (heading, int(length[1]))
        for position, (heading, old_words) in list(candidates.items())[:2]:
            original = ordered[position]
            question = self._fix_question(doc, original, [
                {"ruleId": "WR-03", "message": THIN_SECTION_INSTRUCTION, "quote": heading},
            ], cached)
            revised = self._rewrite(doc, original.index, cached, question, prompt_task="section-expand")
            if not revised or not revised.complete or not revised.text or revised.text == original.text:
                continue
            candidate = ordered.copy()
            candidate[position] = revised
            before, after = assemble(doc, ordered, faq), assemble(doc, candidate, faq)
            try:
                checked = self.check(article, doc, after)
            except BeError:
                break
            if any(f["message"].startswith("CHECK_ERROR") for f in checked["findings"]):
                break
            still_thin = next((f for f in checked["findings"] if f["ruleId"] == "WR-03" and f.get("quote") == heading), None)
            new_length = THIN_SECTION.search(still_thin["message"]) if still_thin else None
            if still_thin and (not new_length or int(new_length[1]) <= old_words):
                continue
            if _new_blockers(report, checked) or new_snapshot_blockers(doc.get("snapshot"), before, after, report, checked):
                continue
            ordered, report = candidate, checked
        return ordered, report

    def _keyword_in_intro(self, article: dict, doc: dict, ordered: list[Part], faq: list[dict],
                          report: dict, cached: list[str]) -> tuple[list[Part], dict]:
        """Đoạn đầu chưa nhắc từ khóa chính thì viết lại mở bài một lần; bản mới dài lệch hẳn hoặc sinh lỗi thì bỏ."""
        position = next((i for i, part in enumerate(ordered) if part.index == INTRO), None)
        keyword = article["focus_keyword"]
        if position is None or len(ordered[position].text.split()) < MIN_INTRO_WORDS or keyword_opens(ordered[position].text, keyword):
            return ordered, report
        old = ordered[position]
        question = self._fix_question(doc, old, [{
            "ruleId": "WR-89", "quote": old.text.split("\n")[0],
            "message": f'Đoạn đầu của mở bài chưa có từ khóa chính. Đưa nguyên văn "{keyword}" vào một trong hai câu đầu, giữ nguyên các ý khác'}], cached)
        revised = self._rewrite(doc, INTRO, cached, question)
        length = len(revised.text.split()) if revised else 0
        if not revised or not revised.complete or not keyword_opens(revised.text, keyword) or not 0.6 <= length / len(old.text.split()) <= 1.4:
            return ordered, report
        candidate = ordered.copy()
        candidate[position] = revised
        before, after = assemble(doc, ordered, faq), assemble(doc, candidate, faq)
        checked = self.check(article, doc, after)
        if _new_blockers(report, checked) or new_snapshot_blockers(doc.get("snapshot"), before, after, report, checked):
            return ordered, report
        return candidate, checked

    def _long_sections(self, doc: dict, ordered: list[Part]) -> list[int]:
        """Vị trí các mục vượt độ dài đã duyệt, thừa nhiều nhất trước; cả bài vẫn đúng tầm thì để yên."""
        sections = doc["outline"]["sections"]
        words = {i: len(p.text.split()) for i, p in enumerate(ordered) if p.index != INTRO}
        target = {i: sections[ordered[i].index]["targetWords"] for i in words}
        if sum(words.values()) <= sum(target.values()) * LONG_ARTICLE:
            return []
        extra = {i: words[i] - target[i] for i in words
                 if words[i] > target[i] * LONG_SECTION and words[i] - target[i] >= LONG_EXTRA_WORDS}
        return sorted(extra, key=lambda i: -extra[i])[:MAX_TRIMS]

    def _trim_long_sections(self, article: dict, doc: dict, ordered: list[Part], faq: list[dict],
                            report: dict, cached: list[str]) -> tuple[list[Part], dict, int]:
        """Rút mục quá dài về độ dài đã duyệt; bản rút mất số, bảng hay từ khóa thì giữ bản cũ."""
        positions = self._long_sections(doc, ordered)
        if not positions:
            return ordered, report, 0
        phrases = [article["focus_keyword"], *article.get("secondary", []),
                   *(k for s in doc["outline"]["sections"] for k in s.get("secondary") or [])]

        def trim(position: int) -> Part | None:
            part = ordered[position]
            target = doc["outline"]["sections"][part.index]["targetWords"]
            question = self._fix_question(doc, part, [{
                "ruleId": "WR-03", "quote": heading_of(doc, part.index),
                "message": f"Mục dài {len(part.text.split())} từ, cần còn khoảng {target} từ, nhiều nhất {round(target * 1.2)} từ"}], cached)
            return self._rewrite(doc, part.index, cached, question, prompt_task="section-trim")

        with ThreadPoolExecutor(max_workers=self.concurrency) as pool:
            jobs = [(position, pool.submit(copy_context().run, trim, position)) for position in positions]
            answers = [(position, job.result()) for position, job in jobs]
        trimmed = 0
        for position, revised in answers:
            old = ordered[position]
            target = doc["outline"]["sections"][old.index]["targetWords"]
            if not revised or not revised.complete or not shorter_and_whole(old.text, revised.text, target, phrases):
                continue
            candidate = ordered.copy()
            candidate[position] = revised
            before, after = assemble(doc, ordered, faq), assemble(doc, candidate, faq)
            checked = self.check(article, doc, after)
            if _new_blockers(report, checked) or new_snapshot_blockers(doc.get("snapshot"), before, after, report, checked):
                continue
            ordered, report, trimmed = candidate, checked, trimmed + 1
        return ordered, report, trimmed

    def _stream(self, doc: dict, index: int, cached: list[str], written: Sequence[tuple[str, str]] = (), note: str = "") -> Iterator[str]:
        task, limit = self._request(doc, index)
        packet = section_packet(doc, index, written, cached, self.page_notes(doc, index)) + note
        return self.llm.stream_text(task, load_prompt("writer", task=task), cached, packet, limit)

    def _write_part(self, doc: dict, index: int, cached: list[str], events: queue.Queue, stop: threading.Event,
                    written: Sequence[tuple[str, str]] = ()) -> None:
        """Chạy trong một luồng: đẩy chữ và kết quả của một phần vào hàng đợi."""
        if stop.is_set():
            return
        events.put(("start", index))
        raw, complete, error, note = "", True, None, ""
        for attempt in (1, 2):
            try:
                for chunk in self._stream(doc, index, cached, written, note):
                    if stop.is_set():
                        return
                    raw += chunk
                    events.put(("delta", index, chunk))
                error = None
                if attempt == 1 and (spelled := spelled_figures(raw)):
                    raw, note = "", digits_note(spelled)
                    events.put(("start", index))
                    continue
            except LlmIncomplete as failure:
                complete = False
                error = failure if failure.stops else None
            except LlmError as failure:
                error = failure
                # Chưa có chữ nào: lỗi dịch vụ, đáng thử lại đúng một lần.
                if attempt == 1 and not raw and not failure.stops:
                    time.sleep(RETRY_WAIT)
                    continue
                complete = False
            except Exception as failure:  # luồng con không được chết im lặng, nếu không SSE chờ mãi
                error, complete = LlmError(f"Lỗi khi viết: {type(failure).__name__}"), False
            break
        complete = complete and not ends_midway(raw)
        events.put(("end", index, make_part(index, raw, complete, other_headings(doc, index), page_titles(doc, index)), error))

    def _faq(self, doc: dict, cached: list[str], written: Sequence[tuple[str, str]] = (),
             failures: list[Exception] | None = None) -> list[dict]:
        questions = doc["outline"]["faq"]
        if not questions:
            return []
        lines = ["Câu hỏi:", *questions]
        if written:
            lines += ["", *_written_block(written)]
        data = tagged("du_lieu", "\n".join(lines))
        try:
            answers = self.llm.json_call("faq", load_prompt("writer", task="faq"), cached, data, FaqAnswers, 1500).answers
        except LlmError as error:
            answers = []
            if failures is not None:
                failures.append(error)
        return [
            {"question": q, "answer": clean_text(answers[i]) if i < len(answers) else ""}
            for i, q in enumerate(questions)
        ]

    def _save(self, article_id: int, draft_doc: dict, report: dict | None, author: str, note: str, user: str,
              *, preserve_generation_mode: bool = True) -> int:
        article = self.store.get_article(article_id)
        current = self.store.get_version(article["draft_version_id"]) if article and article["draft_version_id"] else None
        old_mode = (current or {}).get("content", {}).get("generationMode")
        if preserve_generation_mode and old_mode == "mock":
            draft_doc["generationMode"] = "mock"
        else:
            draft_doc.pop("generationMode", None)
        version = self.store.add_version(article_id, "draft", draft_doc, report, author, note, user)
        self.store.update_article(article_id, draft_version_id=version, status="draft", approved_version_id=None)
        return version

    def _refine(self, doc: dict, parts: list[Part], cached: list[str], findings: list[dict],
                faq: list[dict]) -> tuple[list[Part], list[ReviewEdit], list[dict]]:
        """Một lượt đọc cả bài, sửa thẳng chỗ lặp ý, lạc đề, dài dòng; code bỏ các sửa không an toàn."""
        data = refine_packet(doc, parts, findings, faq, cached)
        edits = self.llm.json_call("refine", load_prompt("writer", task="refine"), cached, data, ReviewEdits, 2500)
        keep = tuple(filter(None, [doc["outline"].get("focusKeyword")]))
        revised, applied = apply_edits(parts, edits.edits, keep, protected_by_section=refine_protected(doc),
                                       invalid_measurements=invalid_measurement_quotes(findings),
                                       link_leads=warning_quotes(findings, "WR-83"))
        return revised, applied, refine_faq(faq, edits.remove_faq, findings)

    def _pages_to_name(self, doc: dict, parts: list[Part], enough: int = MIN_INTERNAL) -> dict[int, list[str]]:
        """Trang nội bộ đã chọn trong dàn ý mà bài chưa có chữ nào đủ rõ để gắn link."""
        targets: dict[int, list[Target]] = {}
        for index, section in enumerate(doc["outline"]["sections"]):
            targets[index] = [
                Target(id=t["targetId"], title=t["title"], url=t["url"], kind=t["kind"])
                for t in section.get("linkTargets") or [] if t.get("kind") != "external"
            ]
        by_id = {t.id: t for section in targets.values() for t in section}
        picks = [{"kind": "internal", "anchor": pick.anchor, "title": by_id[pick.target_id].title, "url": by_id[pick.target_id].url}
                 for pick in deterministic_picks({p.index: p.text for p in parts}, targets)]
        ready = {pick["url"] for pick in strong_internal(picks, doc["outline"].get("focusKeyword") or "")}
        if len(ready) >= enough:
            return {}
        return {index: titles for index, section in targets.items()
                if (titles := [t.title for t in section if t.url not in ready])}

    def _complete(self, article: dict, doc: dict, parts: list[Part], faq: list[dict], report: dict,
                  cached: list[str]) -> tuple[list[Part], dict, int]:
        """Bổ sung từ khóa chính, ví dụ và tên trang nội bộ còn thiếu; bản nào sinh lỗi mới thì bỏ."""
        headings = {i: s["heading"] for i, s in enumerate(doc["outline"]["sections"])}
        focus = doc["outline"].get("focusKeyword") or ""
        with_links = style_of(article["style"]).get("addLinks", True)
        total = 0
        for _ in range(2):
            pages = self._pages_to_name(doc, parts) if with_links and not total else {}
            packet = complete_packet(parts, headings, focus, report, pages)
            if packet is None or (total and not missing_focus(report)):
                break
            try:
                got = self.llm.json_call("complete", load_prompt("writer", task="complete"), cached, packet, CompleteEdits, 3000)
            except LlmError:
                logging.getLogger(__name__).warning("Lượt bổ sung không gọi được AI", exc_info=True)
                break
            before, applied = assemble(doc, parts, faq), 0
            # Cả lượt trước; nếu hỏng thì thử lại từng mục để giữ phần dùng được.
            groups = [got.edits, *([e for e in got.edits if e.section_index == i] for i in sorted({e.section_index for e in got.edits}))]
            for edits in groups:
                candidate, count = apply_complete(parts, edits, refine_protected(doc))
                if not count:
                    continue
                after = assemble(doc, candidate, faq)
                checked = self.check(article, doc, after)
                if (_new_blockers(report, checked) or new_snapshot_blockers(doc.get("snapshot"), before, after, report, checked)
                        or len(checked["findings"]) > len(report["findings"])):
                    continue
                parts, report, before = candidate, checked, after
                applied += count
                if edits is got.edits:
                    break
            if not applied:
                break
            total += applied
        if with_links:
            parts, report, named = self._name_pages(article, doc, parts, faq, report)
            total += named
        return parts, report, total

    def _factcheck(self, article: dict, doc: dict, parts: list[Part], faq: list[dict], report: dict,
                   cached: list[str]) -> tuple[list[Part], list[dict], dict, int]:
        """Sửa chỗ bài nói sai về sản phẩm hoặc trái với nguồn đã đọc; bản sửa sinh lỗi chặn mới thì bỏ."""
        if article.get("research_mode"):
            return parts, faq, report, 0
        _, catalog_text, facts = self._references(article, doc)
        product = f"{catalog_text}\n{facts}"
        linked = "\n".join(self.page_notes(doc).values())
        source = f"{product}\n{reading_facts(reading_of(self.be, article))}\n{linked}"
        headings = {i: s["heading"] for i, s in enumerate(doc["outline"]["sections"])}
        got = self.llm.json_call("factcheck", load_prompt("writer", task="factcheck"), cached,
                                 factcheck_packet(parts, headings, faq, source), CompleteEdits, 3000)
        before = assemble(doc, parts, faq)
        # Số lấy từ nguồn đã đọc có thể bị rule chặn vì không phải dữ liệu Hupuna: khi đó giữ các sửa còn lại.
        for allowed in dict.fromkeys((source, product)):
            revised, revised_faq, count = apply_factcheck(parts, faq, got.edits, allowed)
            if not count:
                break
            after = assemble(doc, revised, revised_faq)
            checked = self.check(article, doc, after)
            if not (_new_blockers(report, checked) or new_snapshot_blockers(doc.get("snapshot"), before, after, report, checked)):
                return revised, revised_faq, checked, count
        return parts, faq, report, 0

    def _name_pages(self, article: dict, doc: dict, parts: list[Part], faq: list[dict], report: dict) -> tuple[list[Part], dict, int]:
        """Bài chưa có link nội bộ nào thì thêm đúng một câu dẫn. Nhiều câu "xem thêm" rời rạc làm bài gượng."""
        added = 0
        products = {t["title"] for s in doc["outline"]["sections"] for t in s.get("linkTargets") or [] if t["kind"] == "product"}
        pages = [(index, title) for index, titles in self._pages_to_name(doc, parts, 1).items() for title in titles]
        for index, title in pages:
            if not self._pages_to_name(doc, parts, 1):
                break
            text = next(p.text for p in parts if p.index == index)
            named = add_reading_line(text, title, added, title in products)
            if named is None:
                continue
            candidate = [replace(p, text=named) if p.index == index else p for p in parts]
            checked = self.check(article, doc, assemble(doc, candidate, faq))
            if _new_blockers(report, checked):
                continue
            parts, report, added = candidate, checked, added + 1
        return parts, report, added

    def _store_image_ideas(self, article: dict, doc: dict, cached: list[str]) -> None:
        """Bài mới viết có sẵn gợi ý ảnh kèm alt; ảnh người dùng đã chọn thì giữ nguyên."""
        try:
            latest = self.store.get_article(article["id"])
            if latest["images"]:
                return
            draft = current_draft(self.store, latest)["content"]["draft"]
            ideas = [idea for idea in suggest_ideas(self.llm, draft, cached) if idea.shot.strip() and idea.alt.strip() and len(idea.alt) <= 125]
            self.store.replace_images(article["id"], [], [dump(idea) for idea in ideas])
        except Exception:
            logging.getLogger(__name__).warning("Không gợi ý được ảnh tự động", exc_info=True)

    def _unfinished(self, article: dict, doc: dict) -> tuple[dict, dict[int, Part], list[dict]]:
        """Bản đang viết dở: dàn ý mang tiêu đề, meta và link của bài, các phần đã xong, FAQ đã trả lời."""
        old = current_draft(self.store, article)["content"]
        draft, outline = old["draft"], doc["outline"]
        if [s["heading"] for s in draft["sections"]] != [s["heading"] for s in outline["sections"]]:
            raise ApiError(409, "OUTLINE_CHANGED", "Dàn ý đã đổi so với bài đang dở, hãy viết lại cả bài")
        kept = {part.index: part for part in parts_of(old)
                if part.complete and part.text.strip() and not ends_midway(part.text)}
        answered = old.get("faq") or []
        if any(not item["answer"].strip() for item in answered) or (outline["faq"] and not answered):
            answered = []
        titles = [draft["title"] if i == doc["chosenTitle"] else title for i, title in enumerate(outline["titles"])]
        outline = {**outline, "titles": titles, "h1": draft.get("h1"), "meta": draft["meta"], "slug": draft["slug"]}
        return {**doc, "outline": outline, "keptLinks": old.get("links") or []}, kept, answered

    def generate(self, article_id: int, user: str, resume: bool = False) -> Iterator[str]:
        """Viết cả bài; `resume` giữ các phần đã xong và chỉ viết phần còn thiếu."""
        parts: dict[int, Part] = {}
        kept: dict[int, Part] = {}
        faq: list[dict] = []
        first_try: dict[int, Part] = {}
        doc, saved = None, False
        stop = threading.Event()
        pool = None

        def rescue():
            # A closed tab or a failed check must not throw away what is already written.
            nonlocal saved
            written = {**first_try, **parts}
            if not saved and any(p.text for p in written.values()):
                saved = True
                self._save(article_id, assemble(doc, list(written.values()), faq), None, "ai", "Viết dở (ngắt giữa chừng)", user,
                           preserve_generation_mode=False)

        try:
            article, doc, cached = self._context(article_id)
            order = [INTRO, *range(len(doc["outline"]["sections"]))]
            events: queue.Queue = queue.Queue()
            if resume:
                doc, kept, faq = self._unfinished(article, doc)
                parts.update(kept)
                if len(parts) == len(order) and (faq or not doc["outline"]["faq"]):
                    raise ApiError(409, "NOTHING_MISSING", "Bài không còn phần nào thiếu")
                yield event("status", {"message": f"AI đang viết nốt {len(order) - len(parts)} phần còn thiếu, giữ {len(parts)} phần đã có"})
                for index in kept:
                    yield event("section_start", {"index": index, "heading": heading_of(doc, index)})
                    yield event("delta", {"index": index, "text": kept[index].text})
                    yield event("section_end", {"index": index, "complete": True})
            else:
                yield event("status", {"message": f"AI đang viết {len(order)} phần theo cụm, cụm sau biết các mục trước đã viết gì"})
            failures: list[Exception] = []

            def pump(expected: set[int]) -> Iterator[str]:
                # Đọc hàng đợi cho tới khi mọi phần trong làn đã xong.
                while not expected <= parts.keys():
                    kind, index, *rest = events.get()
                    if kind == "start":
                        yield event("section_start", {"index": index, "heading": heading_of(doc, index)})
                    elif kind == "delta":
                        yield event("delta", {"index": index, "text": rest[0].replace("⟦", "").replace("⟧", "")})
                    else:
                        part, error = rest
                        parts[index] = part
                        end = {"index": index, "complete": part.complete}
                        if error:
                            failures.append(error)
                            end["error"] = str(error)
                        yield event("section_end", end)
                        yield event("status", {"message": f"Đã xong {len(parts)}/{len(order)} phần"})

            pool = ThreadPoolExecutor(max_workers=self.concurrency)
            sections = [index for index in order[1:] if index not in parts]
            clusters = [sections[i:i + self.cluster] for i in range(0, len(sections), self.cluster)]
            halted: Exception | None = None

            def done() -> tuple[tuple[str, str], ...]:
                # Chỉ mục có chữ mới được mục sau đọc lại, theo thứ tự dàn ý.
                return tuple((heading_of(doc, i), parts[i].text) for i in order[1:] if i in parts and parts[i].text)

            lanes = len(clusters) + 1
            for number, cluster in enumerate(clusters, 1):
                yield event("status", {"message": f"Đang viết cụm {number}/{lanes}", "cluster": number, "clusters": lanes})
                seen = done()
                for index in cluster:
                    pool.submit(copy_context().run, self._write_part, doc, index, cached, events, stop, seen)
                yield from pump(set(cluster))
                # AI hết lượt hoặc khóa bị từ chối: gọi tiếp mục nào cũng hỏng, dừng để người dùng viết nốt sau.
                halted = next((error for error in failures if getattr(error, "stops", False)), None)
                if halted:
                    break
            if not halted:
                # Làn cuối: mở bài và FAQ đọc được toàn bộ thân bài.
                seen = done()
                yield event("status", {"message": f"Đang viết cụm {lanes}/{lanes}", "cluster": lanes, "clusters": lanes})
                faq_job = None if faq else pool.submit(copy_context().run, self._faq, doc, cached, seen, failures)
                if INTRO not in parts:
                    pool.submit(copy_context().run, self._write_part, doc, INTRO, cached, events, stop, seen)
                    yield from pump({INTRO})
                faq = faq_job.result() if faq_job else faq
                halted = next((error for error in failures if getattr(error, "stops", False)), None)
            unfinished = [index for index in order if index in parts and not parts[index].complete]
            unanswered = any(not item["answer"].strip() for item in faq)
            if not halted and (unfinished or unanswered) and any(p.text for p in parts.values()):
                # Bài thiếu một phần thì các bước biên tập, đối chiếu và gắn link đều bị bỏ, nên đáng viết lại một lần.
                yield event("status", {"message": "AI đang viết lại phần chưa xong"})
                first_try.update({index: parts.pop(index) for index in unfinished})
                seen = done()
                faq_job = pool.submit(copy_context().run, self._faq, doc, cached, seen, failures) if unanswered else None
                for index in unfinished:
                    pool.submit(copy_context().run, self._write_part, doc, index, cached, events, stop, seen)
                yield from pump(set(unfinished))
                for index in unfinished:
                    if not parts[index].complete and len(parts[index].text) < len(first_try[index].text):
                        parts[index] = first_try[index]
                faq = faq_job.result() if faq_job else faq
                halted = next((error for error in failures if getattr(error, "stops", False)), None)
            if failures and not any(p.text for p in parts.values()):
                raise failures[0]
            for index in order:
                parts.setdefault(index, Part(index, "", False))
            faq = faq or [{"question": question, "answer": ""} for question in doc["outline"]["faq"]]
            yield event("status", {"message": "Đang chấm rule"})
            cleaned = 0
            keep = [article["focus_keyword"], *article.get("secondary", []),
                    *(k for s in doc["outline"]["sections"] for k in s.get("secondary") or [])]
            for part in (part for index, part in parts.items() if index not in kept):
                part.text, changes = clean_voice(part.text, keep)
                cleaned += len(changes)
            ordered = [parts[i] for i in order]
            # Code rules only: the judge runs on "Chấm kỹ (AI)".
            report = self.check(article, doc, assemble(doc, ordered, faq))
            saved = True
            missing = sum(not part.complete for part in ordered)
            done_note = f"AI viết dở, còn thiếu {missing} phần" if missing else "AI viết nốt phần thiếu" if resume else "AI viết bài"
            note = f"{done_note} · dọn văn {cleaned} chỗ" if cleaned else done_note
            self._save(article_id, assemble(doc, ordered, faq), report, "ai", note, user,
                       preserve_generation_mode=False)
            if halted:
                # Chưa phải bài hoàn chỉnh: biên tập, link và ảnh để dành cho lượt viết nốt.
                yield event("report", {"report": report})
                left = f"Đã lưu phần viết được, bài còn thiếu {missing} phần" if missing else "Đã lưu bài, phần hỏi đáp chưa có câu trả lời"
                yield event("error", {"message": f"{halted}. {left}. Khi AI dùng lại được, bấm “Viết nốt phần thiếu”."})
                return
            snapshot = doc.get("snapshot")
            check_failed = any(str(f.get("message", "")).startswith("CHECK_ERROR") for f in report["findings"])
            complete = all(part.complete for part in ordered)
            if not check_failed and complete:
                revised, checked = self._fill_thin_sections(article, doc, ordered, faq, report, cached)
                filled = sum(old.text != new.text for old, new in zip(ordered, revised))
                if filled:
                    ordered, report = revised, checked
                    self._save(article_id, assemble(doc, ordered, faq), report, "ai",
                               f"AI viết thêm mục mỏng: {filled} mục", user)
                if self.refine:
                    try:
                        opened, checked = self._keyword_in_intro(article, doc, ordered, faq, report, cached)
                        if opened is not ordered:
                            ordered, report = opened, checked
                            self._save(article_id, assemble(doc, ordered, faq), report, "ai", "AI đưa từ khóa chính vào mở bài", user)
                    except (LlmError, BeError) as error:
                        yield event("status", {"message": f"Không sửa được mở bài, giữ bản trước: {error}"})
                if self.refine and self._long_sections(doc, ordered):
                    yield event("status", {"message": "AI đang rút gọn các mục dài hơn dàn ý"})
                    try:
                        ordered, report, trimmed = self._trim_long_sections(article, doc, ordered, faq, report, cached)
                        if trimmed:
                            self._save(article_id, assemble(doc, ordered, faq), report, "ai",
                                       f"AI rút gọn mục dài: {trimmed} mục", user)
                    except (LlmError, BeError) as error:
                        yield event("status", {"message": f"Không rút gọn được, giữ bản trước: {error}"})
            if self.refine and not check_failed and complete:
                yield event("status", {"message": "AI đang biên tập cả bài"})
                edit_count = 0
                try:
                    findings = auto_fix_findings(report)
                    candidate, applied, revised_faq = self._refine(doc, ordered, cached, findings, faq)
                    edit_count = len(applied) + len(faq) - len(revised_faq)
                    if edit_count:
                        revised = assemble(doc, candidate, revised_faq)
                        checked = self.check(article, doc, revised)
                        before = assemble(doc, ordered, faq)
                        new_fact_blockers = new_snapshot_blockers(snapshot, before, revised, report, checked)
                        if _new_blockers(report, checked) or new_fact_blockers:
                            edit_count = 0
                            yield event("status", {"message": "Bản biên tập có lỗi mới, đã giữ bản trước."})
                except (LlmError, BeError) as error:
                    edit_count = 0
                    yield event("status", {"message": f"Không biên tập được, giữ bản AI viết: {error}"})
                if edit_count:
                    revised["autoFixed"] = auto_fixed(report, checked)
                    report, ordered = checked, candidate
                    self._save(article_id, revised, report, "ai", f"AI biên tập: {edit_count} chỗ", user)
                    yield event("refined", {"applied": edit_count, "edits": [
                        {"sectionIndex": e.section_index, "kind": e.kind, "reason": e.reason} for e in applied]})
                final_faq = revised_faq if edit_count else faq
                yield event("status", {"message": "AI đang đối chiếu bài với dữ liệu sản phẩm"})
                try:
                    ordered, final_faq, report, corrected = self._factcheck(article, doc, ordered, final_faq, report, cached)
                    if corrected:
                        self._save(article_id, assemble(doc, ordered, final_faq), report, "ai",
                                   f"AI đối chiếu sản phẩm: {corrected} chỗ", user)
                except (LlmError, BeError) as error:
                    yield event("status", {"message": f"Không đối chiếu được, giữ bản trước: {error}"})
                yield event("status", {"message": "AI đang bổ sung từ khóa, ví dụ và liên kết còn thiếu"})
                try:
                    ordered, report, added = self._complete(
                        article, doc, ordered, final_faq, report, cached)
                    if added:
                        self._save(article_id, assemble(doc, ordered, final_faq), report, "ai",
                                   f"AI bổ sung: {added} chỗ", user)
                except (LlmError, BeError) as error:
                    yield event("status", {"message": f"Không bổ sung được, giữ bản trước: {error}"})
            if complete and style_of(article["style"]).get("addLinks", True) and hasattr(self, "suggest_links"):
                yield event("status", {"message": "Đang gợi ý liên kết…"})
                report = self._insert_outside_link(article_id, doc, report, user) or report
                self._store_link_suggestions(article_id)
                report = self._insert_strong_links(article_id, user) or report
            if self.refine and not check_failed and complete:
                yield event("status", {"message": "Đang gợi ý ảnh và mô tả ảnh"})
                self._store_image_ideas(article, doc, cached)
            yield event("report", {"report": report})
            yield event("done", {"detail": dump(views.detail(self.store, article_id))})
        except (LlmError, BeError, ApiError) as error:
            rescue()
            yield event("error", {"message": str(error)})
        finally:
            stop.set()
            if pool:
                pool.shutdown(wait=False, cancel_futures=True)
            rescue()

    def _store_link_suggestions(self, article_id: int) -> None:
        """Suggestions ride on the final version; any failure leaves the draft as it is."""
        try:
            version_id = self.store.get_article(article_id)["draft_version_id"]
            got = self.suggest_links(article_id, self.external_links)
            if version_id and got["suggestions"]:
                self.store.set_content_field(version_id, "linkSuggestions", {**got, "versionId": version_id})
        except Exception:
            logging.getLogger(__name__).warning("Không gợi ý được liên kết tự động", exc_info=True)

    def _insert_outside_link(self, article_id: int, doc: dict, report: dict, user: str) -> dict | None:
        """Một link tới nguồn đáng tin bên ngoài, vì Rank Math trừ điểm bài không có link nào ra ngoài."""
        try:
            article = self.store.get_article(article_id)
            content = self.store.get_version(article["draft_version_id"])["content"]
            linked = add_outside_link(content, article, external_targets(self.external_links))
            if linked is None:
                return None
            checked = self.check(article, doc, linked)
            if _new_blockers(report, checked):
                return None
            self._save(article_id, linked, checked, "ai", "Thêm link tới nguồn bên ngoài", user)
            return checked
        except Exception:
            logging.getLogger(__name__).warning("Không gắn được link ngoài", exc_info=True)
            return None

    def _insert_strong_links(self, article_id: int, user: str) -> dict | None:
        """Link nội bộ có anchor nói rõ trang đích được gắn sẵn; người dùng vẫn gỡ được, phần còn lại vẫn là gợi ý."""
        try:
            article = self.store.get_article(article_id)
            content = self.store.get_version(article["draft_version_id"])["content"]
            stored = content.get("linkSuggestions") or {}
            chosen = strong_internal(stored.get("suggestions", []), article["focus_keyword"], article.get("source_url"))
            outside = [link for link in content.get("links") or [] if link["kind"] == "external"]
            if len(outside) < len(content.get("links") or []) or not chosen:
                return None
            links = [DraftLink.model_validate(link) for link in outside] + [DraftLink.model_validate({k: v for k, v in item.items() if k != "reason"}) for item in chosen]
            return self.set_links(article_id, links, user, self.external_links)["report"]
        except Exception:
            logging.getLogger(__name__).warning("Không gắn được liên kết tự động", exc_info=True)
            return None

    def regenerate(self, article_id: int, index: int, user: str) -> Iterator[str]:
        try:
            article, doc, cached = self._context(article_id)
            old = current_draft(self.store, article)["content"]
            parts = parts_of(old)
            if not -1 <= index < len(doc["outline"]["sections"]) or len(parts) != len(doc["outline"]["sections"]) + 1:
                raise ApiError(409, "OUTLINE_CHANGED", "Dàn ý đã đổi, hãy viết lại cả bài")
            yield event("status", {"message": f"AI đang viết lại: {heading_of(doc, index)}"})
            yield event("section_start", {"index": index, "heading": heading_of(doc, index)})
            # Mục đang viết lại không thấy chính nó; mở bài đứng cuối để thấy toàn bộ thân bài.
            written = [(s["heading"], parts[i + 1].text) for i, s in enumerate(doc["outline"]["sections"])
                       if i != index and parts[i + 1].text]
            if index != INTRO and parts[0].text:
                written.append((heading_of(doc, INTRO), parts[0].text))
            raw, complete, note = "", True, ""
            for _ in range(2):
                try:
                    for chunk in self._stream(doc, index, cached, written, note):
                        raw += chunk
                        yield event("delta", {"index": index, "text": chunk.replace("⟦", "").replace("⟧", "")})
                except LlmIncomplete:
                    complete = False
                except LlmError:
                    if not raw:
                        raise
                    complete = False
                spelled = spelled_figures(raw)
                if note or not complete or not spelled:
                    break
                raw, note = "", digits_note(spelled)
                yield event("section_start", {"index": index, "heading": heading_of(doc, index)})
            complete = complete and not ends_midway(raw)
            part = make_part(index, raw, complete, other_headings(doc, index), page_titles(doc, index))
            yield event("section_end", {"index": index, "complete": part.complete})
            parts[index + 1] = part
            draft_doc = assemble(doc, parts, old["faq"], old["draft"], old.get("links"))
            report = self.check(article, doc, draft_doc)
            yield event("report", {"report": report})
            self._save(article_id, draft_doc, report, "ai", f"AI viết lại: {heading_of(doc, index)}", user)
            yield event("done", {"detail": dump(views.detail(self.store, article_id))})
        except (LlmError, BeError, ApiError) as error:
            yield event("error", {"message": str(error)})

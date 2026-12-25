"use client"; // the article tab: watch all parts being written in parallel, edit finished ones, ask the AI, fix rule findings

import {
  ArticleClosingSchema,
  OutlineSavedSchema,
  RuleReportSchema,
  type DraftDoc,
  type DraftLink,
  type FindingDto,
  type RuleReportDto,
} from "@seo/shared";
import { ArticleDetailSchema, type ArticleDetail } from "../../_utils/article-contract";
import { trackWait } from "../../_utils/article-form";
import { Fragment, memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { postStream, useStream } from "@/lib/use-stream";
import { button, field, primary, Problem, TaskLoading } from "../../../_components/ui";
import { ModelPicker, readStoredAiModel } from "../../_components/model-picker";
import { applyEvent, INTRO, mergeUserEdits, missingCount, openBlocking, refineNotice, sameSkip, unwrittenParts, type StreamState } from "../_utils/draft-stream";
import { keywordUsage } from "../_utils/keyword-usage";
import { isStale, textsOf } from "../_utils/links";
import { draftFields, findingField, focusLocation, locate, nextHit, type Location } from "../_utils/finding-location";
import { seoCheck } from "../_utils/seo-check";
import { draftStats, writeProgress, type WriteProgress } from "../_utils/steps";
import { SAVE_LABEL, useAutosave } from "../_utils/use-autosave";
import { replacementFor } from "../_utils/selection";
import { ACTION_SLOT, SAVE_SLOT } from "./article-header";
import { CompareSection } from "./variant-compare";
import { Counter, LIMITS } from "./counter";
import { DraftChat } from "./draft-chat";
import { DraftSection, type Highlight } from "./draft-section";
import { GooglePreview } from "./google-preview";
import { Ideas } from "./ideas";
import { ArticleClosingBlocks } from "./article-closing";
import { LinkPanel } from "./link-panel";
import type { EditAction, Preview } from "./selection-menu";
import { SectionNav, type NavId, type NavItem } from "./section-nav";
import { appendFact, factLine, samePlaceholders, sentenceAround } from "../_utils/fill";
import { ReviewPoints } from "./review-points";
import { reviewPoints } from "../_utils/review-points";
import { SlidingTabs } from "../../../_components/sliding-tabs";
import { ScorePanel } from "./score-panel";
import { SidePanel } from "../../../research/[id]/_components/side-panel";
import { SkipActions } from "./skip-actions";
import { addProposal, dropProposal, mergeFix, paragraphRange, type Span, type FixProposal, type FixProposals } from "../_utils/proposals";

type Claims = DraftDoc["draft"]["claims"];
type Proposal = Preview & { index: number; claims: Claims; before: string; versionId: number };

function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => trackWait(Date.now(), setSeconds), []);
  return <span aria-live="off" className="tabular-nums">{seconds}s</span>;
}
type Skips = ArticleDetail["skips"];

const partId = (id: NavId) => `part-${id}`;

const addClaims = (claims: Claims, more: Claims) => [...claims, ...more.filter((m) => !claims.some((c) => c.sentence === m.sentence && c.sourceId === m.sourceId))];

/** Findings the AI cannot rewrite (no quote to work with), still open for the user to fix by hand. */
const manualCount = (report: RuleReportDto | null, skips: Skips) =>
  report ? report.findings.filter((f) => (f.level === "H" || f.level === "B") && !f.quote && !skips.some((s) => sameSkip(f, s, report?.findings))).length : 0;

/** Replaces one part of the document and keeps its claims. */
function withText(doc: DraftDoc, index: number, text: string, claims?: Claims): DraftDoc {
  const draft = index === INTRO ? { ...doc.draft, intro: text } : { ...doc.draft, sections: doc.draft.sections.map((s, i) => (i === index ? { ...s, text } : s)) };
  return {
    ...doc,
    draft: claims ? { ...draft, claims: addClaims(draft.claims, claims) } : draft,
    incomplete: doc.incomplete.filter((i) => i !== index || !text.trim()),
  };
}

/** The editor remounts after a whole-article write; the whole-article review runs once the new one is up. */
let pendingReview: { articleId: number; versionId: number | null } | null = null;
export function askReviewAfterRemount(articleId: number, versionId: number | null) {
  pendingReview = { articleId, versionId };
}
function reviewPending(articleId: number, versionId: number | null) {
  return pendingReview?.articleId === articleId && pendingReview.versionId === versionId;
}
function clearPendingReview(articleId: number, versionId: number | null) {
  if (reviewPending(articleId, versionId)) pendingReview = null;
}

export type ChecksRequest = { count: number; detailed: boolean };

type Props = {
  detail: ArticleDetail;
  comparison?: {
    sectionIds: readonly (string | undefined)[];
    peerLabel?: string;
    peerSections: readonly { sectionId: string; heading: string; text: string }[];
  };
  /** Start writing as soon as the tab opens (right after the outline was approved). */
  autoStart: boolean;
  replace: (next: ArticleDetail, notice?: string) => void;
  saved: (draft: DraftDoc, report: RuleReportDto, versionId: number) => void;
  patch: (part: Partial<ArticleDetail>) => void;
  /** `count` goes up each time the user asks to see the checks; `detailed` also opens the full list. */
  checksRequest: ChecksRequest;
  /** Tells the header card how far the AI has got (null when it is not writing). */
  onProgress: (progress: WriteProgress | null) => void;
};

export const DraftEditor = memo(function DraftEditor({ detail, comparison, autoStart, replace, saved, patch, checksRequest, onProgress }: Props) {
  const base = `writing/articles/${detail.id}`;
  const [doc, setDoc] = useState(detail.draft);
  const [liveReport, setLiveReport] = useState<RuleReportDto | null>(null);
  const [live, setLive] = useState<StreamState>({});
  /** Parts the user edited while the AI was writing; merged over the AI save on done. */
  const [edited, setEdited] = useState<Record<number, string>>({});
  const [drafting, setDrafting] = useState(false);
  /** The whole article is being written: the outline gives the sections. */
  const [whole, setWhole] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  /** The block last jumped to from the list on the left (the whole article stays on the page). */
  const [selected, setSelected] = useState<NavId>("head");
  const [checksOpen, setChecksOpen] = useState(false);
  const [railTab, setRailTab] = useState<"chat" | "checks">("checks");
  const [detailed, setDetailed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [currentFinding, setCurrentFinding] = useState<FindingDto>();
  const [cursor, setCursor] = useState(0);
  const [showChoices, setShowChoices] = useState(false);
  const [hitIndex, setHitIndex] = useState(0);
  const [returnPoint, setReturnPoint] = useState<{ y: number; focus: HTMLElement | null; part: NavId } | null>(null);
  const lastRequest = useRef(checksRequest.count);
  const firstPoint = useRef(() => {});
  const hasDraft = doc !== null;
  useEffect(() => {
    if (!checksRequest.count || checksRequest.count === lastRequest.current || !panel.current) return;
    lastRequest.current = checksRequest.count;
    const el = panel.current;
    if (!el.getClientRects().length) {
      const frame = requestAnimationFrame(() => {
        setRailTab("checks");
        if (checksRequest.detailed) setDetailed(true);
        setChecksOpen(true);
      });
      return () => { cancelAnimationFrame(frame); lastRequest.current = 0; };
    }
    const frame = requestAnimationFrame(() => {
      setRailTab("checks");
      if (!checksRequest.detailed) return firstPoint.current();
      setDetailed(true);
      el.scrollIntoView({ block: "nearest" });
      el.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [checksRequest, drafting, hasDraft]);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const version = useRef(detail.draftVersionId);
  const editId = useRef(0);
  const [editError, setEditError] = useState<{ index: number; message: string; conflict?: boolean } | null>(null);
  const [locationError, setLocationError] = useState(false);
  const [undo, setUndo] = useState<{ index: number; before: DraftDoc; after: DraftDoc } | null>(null);
  useEffect(() => { version.current = detail.draftVersionId; }, [detail.draftVersionId]);
  const [fixes, setFixes] = useState<FixProposals>({});
  const [message, setMessage] = useState("");
  const [fixMessage, setFixMessage] = useState("");
  const [manual, setManual] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [fixError, setFixError] = useState<string | null>(null);
  const stream = useStream();
  const report = stream.busy && liveReport ? liveReport : detail.draftReport;
  const fixStream = useStream();
  const requests = useRef(new Map<string, AbortController>());
  const [pending, setPending] = useState<string[]>([]);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const anyFix = fixStream.busy || pending.length > 0;
  const cancelRequests = useCallback(() => {
    for (const request of requests.current.values()) request.abort();
    requests.current.clear();
  }, []);
  useEffect(() => cancelRequests, [cancelRequests]);
  const docRef = useRef<DraftDoc | null>(detail.draft);
  const reportRef = useRef<RuleReportDto | null>(detail.draftReport);
  const editedRef = useRef<Record<number, string>>({});

  const save = useCallback(
    async (next: DraftDoc) => {
      try {
        const got = await callBe(OutlineSavedSchema, `${base}/draft`, jsonBody("PUT", next));

        version.current = got.versionId;
        saved(next, got.report, got.versionId);
        setError(null);
      } catch (cause) {
        setError(errorMessage(cause));
        throw cause;
      }
    },
    [base, saved],
  );
  const autosave = useAutosave(save);
  const stop = stream.abort;
  const stopFixes = fixStream.abort;
  useEffect(() => () => { editId.current++; stop(); }, [stop]);
  useEffect(() => stopFixes, [stopFixes]);
  useEffect(() => {
    reportRef.current = report;
  }, [report]);

  function change(next: DraftDoc) {
    setUndo(null);
    docRef.current = next;
    setDoc(next);
    autosave.schedule(next);
  }

  function textAt(index: number) {
    const current = docRef.current;
    if (!current) return "";
    return index === INTRO ? current.draft.intro : (current.draft.sections[index]?.text ?? "");
  }

  /** While the writer holds the lock, edits stay in the browser and are merged over the AI save on done. */
  function editLive(index: number, text: string) {
    editedRef.current = { ...editedRef.current, [index]: text };
    setEdited(editedRef.current);
  }

  // A single fix only proposes text. Different paragraphs can stream independently.
  async function fixOne(finding: FindingDto, index: number, span: Span, key: string) {
    const running = requests.current;
    if (running.has(key) || autosave.state !== "saved" || stream.busy || fixStream.busy) return;
    const controller = new AbortController();
    running.set(key, controller);
    setPending([...running.keys()]);
    setIssues(old => ({ ...old, [key]: "" }));
    const before = textAt(index);
    let message = "AI chưa tạo được đề xuất. Hãy thử lại.";
    let received = false;
    try {
      await postStream(`${base}/draft/fix`, {
        ruleId: finding.ruleId, quote: finding.quote, target: finding.target, expectedVersionId: detail.draftVersionId,
      }, controller.signal, (name, data) => {
        if (controller.signal.aborted) return;
        const p = data as Partial<FixProposal> & { sectionIndex?: number; message?: string };
        if (name === "error") message = p.message || message;
        if (name !== "proposal" || p.sectionIndex !== index || typeof p.text !== "string") return;
        if (textAt(index) !== before) {
          message = "Mục đã thay đổi. Hãy kiểm tra lại.";
          return;
        }
        const item = { before, text: p.text, claims: p.claims ?? [], findings: p.findings ?? [] };
        if (!mergeFix(undefined, item, span)) {
          message = "Đề xuất thay đổi cả phần ngoài đoạn lỗi. Hãy thử lại.";
          return;
        }
        received = true;
        setFixes(all => {
          const merged = mergeFix(all[index], item, span);
          return merged ? addProposal(all, index, merged, textAt(index)) : all;
        });
      });
    } finally {
      if (running.get(key) === controller) {
        running.delete(key);
        setPending([...running.keys()]);
        if (!received && !controller.signal.aborted) setIssues(old => ({ ...old, [key]: message }));
      }
    }
  }

  /** Whole-article actions remain exclusive. */
  async function runFixStream(path: string, body: unknown, kind: "fix" | "review" | "drop") {
    if (requests.current.size) return;
    setFixError(null);
    setManual(0);
    if (!(await autosave.flush())) return;
    const current = docRef.current;
    if (!current) return;
    // What each part held when the AI read it: a proposal only applies to that same text.
    const before = new Map<number, string>([[INTRO, current.draft.intro], ...current.draft.sections.map((s, i) => [i, s.text] as [number, string])]);
    setReviewing(kind === "review");
    setFixMessage(kind === "review" ? "AI đang rà cả bài…" : "");
    await fixStream.run(path, body, (name, data) => {
      const p = data as { message?: string; sectionIndex?: number; text?: string; claims?: Claims; findings?: FixProposal["findings"] };
      if (name === "status") setFixMessage(p.message ?? (kind === "review" ? "AI đang rà cả bài…" : ""));
      if (name === "proposal" && typeof p.sectionIndex === "number" && typeof p.text === "string") {
        const index = p.sectionIndex;
        const read = before.get(index);
        if (read === undefined) return;
        const item: FixProposal = { text: p.text, claims: p.claims ?? [], findings: p.findings ?? [], before: read };
        setFixes((all) => addProposal(all, index, item, textAt(index)));
      }
      if (name === "error") setFixError(p.message ?? "AI lỗi, hãy thử lại");
    });
    setReviewing(false);
    setFixMessage("");
    if (kind === "fix") setManual(manualCount(reportRef.current, detail.skips));
  }

  // A whole-article write remounts the editor; run its review after that.
  const reviewRef = useRef(() => {});
  useEffect(() => {
    reviewRef.current = () => void runFixStream(`${base}/draft/review`, {}, "review");
  });
  useEffect(() => {
    if (!reviewPending(detail.id, detail.draftVersionId)) return;
    const timer = setTimeout(() => {
      clearPendingReview(detail.id, detail.draftVersionId);
      reviewRef.current();
    }, 0);
    return () => clearTimeout(timer);
  }, [detail.id, detail.draftVersionId]);

  /** Runs one streamed writing job, merges the user's edits over the AI save, then reloads the article. */
  async function write(path: string, body: unknown) {
    editId.current++;
    setEditError(null);
    setError(null);
    setProposal(null);
    fixStream.abort();
    cancelRequests();
    setPending([]);
    setIssues({});
    setFixes({});
    setManual(0);
    setFixError(null);
    setFixMessage("");
    if (!(await autosave.flush())) return;
    editedRef.current = {};
    setEdited({});
    // Every part gets its box at once when the whole article is written (spec §10).
    const initial: StreamState = {};
    setWhole(path === "draft/generate");
    if (path === "draft/generate") {
      initial[INTRO] = { text: "", state: "writing" };
      (detail.outline?.outline.sections ?? doc?.draft.sections ?? []).forEach((_, i) => {
        initial[i] = { text: "", state: "writing" };
      });
    }
    setLive(initial);
    setDrafting(true);
    setMessage("Đang bắt đầu…");
    let final: ArticleDetail | null = null;
    let failure = "";
    let note = "";
    let applied = 0;
    setLiveReport(null);
    const aiModel = readStoredAiModel();
    const requestBody = aiModel && typeof body === "object" && body !== null ? { ...body, aiModel } : body;
    await stream.run(`${base}/${path}`, requestBody, (name, data) => {
      const p = data as { message?: string; index?: number; text?: string; complete?: boolean; report?: unknown; detail?: unknown; applied?: number; cluster?: number; clusters?: number };
      if (name === "status") {
        setMessage(p.message ?? "");
        note = p.message ?? "";
        if (path === "draft/generate") {
          const next = writeProgress(p);
          if (next) onProgress(next);
        }
      }
      if (name === "refined") applied = p.applied ?? 0;
      if (name === "section_start" || name === "delta" || name === "section_end") setLive((l) => applyEvent(l, { name, index: p.index, text: p.text, complete: p.complete }));
      if (name === "report") {
        const r = RuleReportSchema.safeParse(p.report);
        if (r.success) setLiveReport(r.data);
        else setError("Dữ liệu chấm bài từ máy chủ không hợp lệ. Hãy bấm chấm lại.");
      }
      if (name === "error") failure = p.message ?? "AI lỗi, hãy thử lại";
      if (name === "done") {
        const d = ArticleDetailSchema.safeParse(p.detail);
        if (d.success) final = d.data;
        else failure = "Dữ liệu bài viết từ máy chủ không hợp lệ. Hãy tải lại trang.";
      }
    }, base);
    setMessage("");
    onProgress(null);
    const done = final as ArticleDetail | null;
    const unchanged = note.startsWith("Không có đoạn nào") ? note : "";
    if (done) {
      let next = done;
      const edits = editedRef.current;
      if (done.draft && Object.keys(edits).length > 0) {
        const merged = mergeUserEdits(done.draft, edits);
        try {
          const got = await callBe(OutlineSavedSchema, `${base}/draft`, jsonBody("PUT", merged));
          next = { ...done, draft: merged, draftReport: got.report, draftVersionId: got.versionId, approvedVersionId: null, status: "draft" };
        } catch (cause) {
          setError(`Bản AI đã lưu nhưng chưa áp được phần bạn sửa: ${errorMessage(cause)}`);
        }
      }
      setDrafting(false);
      if (path === "draft/generate") askReviewAfterRemount(next.id, next.draftVersionId);
      return replace(next, [unchanged, refineNotice(applied)].filter(Boolean).join(" "));
    }
    // Stopped or failed: the writer keeps what it had written, so show that.
    setDrafting(false);
    await reload(failure);
  }

  async function reload(failure: string) {
    try {
      let next = await callBe(ArticleDetailSchema, base);
      const edits = editedRef.current;
      if (next.draft && Object.keys(edits).length > 0) {
        const merged = mergeUserEdits(next.draft, edits);
        const got = await callBe(OutlineSavedSchema, `${base}/draft`, jsonBody("PUT", merged));
        next = { ...next, draft: merged, draftReport: got.report, draftVersionId: got.versionId, approvedVersionId: null, status: "draft" };
      }
      // An unfinished article says itself why the AI stopped.
      if (next.draftVersionId !== detail.draftVersionId) return replace(next, next.runError && next.draft?.incomplete.length ? "" : failure);
    } catch (cause) {
      failure ||= errorMessage(cause);
    }
    setLive({});
    editedRef.current = {};
    setEdited({});
    if (failure) setError(failure);
  }

  const start = useRef(() => {});
  useEffect(() => {
    start.current = () => void write("draft/generate", {});
  });
  useEffect(() => {
    if (!autoStart) return;
    // Deferred so that React's double mount in development starts only one run.
    const timer = setTimeout(() => start.current(), 0);
    return () => clearTimeout(timer);
  }, [autoStart]);

  function cancelEdit() {
    editId.current++;
    stream.abort();
    setProposal(null);
    setEditError(null);
  }

  async function aiEdit(index: number, selection: string, action: EditAction | "fill", instruction: string | null, span?: Span, placeholder?: string) {
    const id = ++editId.current;
    const before = textAt(index);
    const textareaValue = before.replace(/\r\n?/g, "\n");
    const fail = (message: string, conflict = false) => {
      if (id !== editId.current) return;
      setProposal(null);
      setEditError({ index, message, conflict });
    };
    const stale = "Nội dung đã đổi. Hãy chọn lại đoạn cần sửa.";
    if (span ? !selection || textareaValue.slice(span.start, span.end) !== selection : selection !== "") return fail(stale, true);
    setError(null);
    setEditError(null);
    if (!(await autosave.flush())) return fail("Chưa lưu được bài. Hãy thử lưu lại.");
    const versionId = version.current;
    if (versionId == null || before !== textAt(index)) return fail(stale, true);
    let range;
    if (span) {
      if (!globalThis.crypto?.subtle) return fail("Hãy mở trang qua HTTPS để sửa đoạn đã chọn.");
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(textareaValue));
      const textHash = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
      range = { ...span, versionId, textHash };
    }
    if (id !== editId.current) return;
    if (version.current !== versionId || before !== textAt(index)) return fail(stale, true);
    setProposal({ index, before, versionId, text: "", claims: [], done: false });
    let finished = false;
    let proposed = false;
    await stream.run(`${base}/draft/ai-edit`, { sectionIndex: index, selection: span ? selection : null, range, action, instruction, placeholder }, (name, data) => {
      if (id !== editId.current || finished) return;
      const p = data as { text?: string; claims?: Claims; message?: string; status?: number; code?: string };
      if (name === "delta") setProposal((old) => old && { ...old, text: old.text + (p.text ?? "") });
      if (name === "error" || name === "proposal") {
        finished = true;
        if (name === "error" || !p.text?.trim()) return fail(p.message || "Chưa có đề xuất. Hãy thử lại.", p.status === 409 || p.code === "STALE_SELECTION");
        if (span && replacementFor(textareaValue, p.text.replace(/\r\n?/g, "\n"), span) === null) {
          return fail("Đề xuất ảnh hưởng đến phần ngoài vùng chọn. Hãy thử lại.");
        }
        if (version.current !== versionId || textAt(index) !== before) return fail(stale, true);
        proposed = true;
        setProposal({ index, before, versionId, text: p.text, claims: p.claims ?? [], done: true });
      }
    });
    if (!finished) fail("Kết nối bị ngắt. Hãy thử lại.");
    return proposed;
  }

  function setText(index: number, text: string, claims?: Claims) {
    if (!doc) return;
    setFixes((all) => dropProposal(all, index));
    change(withText(doc, index, text, claims));
  }

  function acceptFix(index: number) {
    const fix = fixes[index];
    if (!fix || fix.before !== textAt(index)) return;
    setText(index, fix.text, fix.claims);
  }

  /** One save for every proposal: applying them one by one would write over the same stale document. */
  function acceptAllFixes() {
    if (!doc) return;
    const usable = Object.entries(fixes)
      .map(([key, fix]) => [Number(key), fix] as const)
      .filter(([index, fix]) => (index === INTRO ? doc.draft.intro : (doc.draft.sections[index]?.text ?? "")) === fix.before);
    setFixes({});
    if (usable.length > 0) change(usable.reduce((next, [index, fix]) => withText(next, index, fix.text, fix.claims), doc));
  }

  /** Links sit beside the text: they are saved on their own and never touch the text boxes. */
  async function saveLinks(links: DraftLink[]) {
    if (!(await autosave.flush())) throw new Error("Chưa lưu được bài, hãy thử lại");
    const current = docRef.current;
    if (!current) return;
    const got = await callBe(OutlineSavedSchema, `${base}/draft/links`, jsonBody("PUT", { links }));
    if (current !== docRef.current) throw new Error("Nội dung vừa thay đổi. Hãy kiểm tra lại liên kết.");
    const texts = textsOf(current);
    const next = { ...current, links: links.filter((l) => !isStale(l, texts)) };
    docRef.current = next;
    setDoc(next);

    saved(next, got.report, got.versionId);
  }

  async function checkDraft(useJudge: boolean) {
    if (!(await autosave.flush())) throw new Error("Chưa lưu được bài, hãy thử lại");
    const judgedDoc = docRef.current;
    const next = await callBe(RuleReportSchema, `${base}/draft/check`, jsonBody("POST", { useJudge }));
    if (judgedDoc !== docRef.current) throw new Error("Bài đã thay đổi trong lúc chấm. Hãy chấm lại bản mới.");

    patch({ draftReport: next });
  }

  const fields = doc ? draftFields(doc) : [];
  const positions = new Map((report?.findings ?? []).map(f => [f, locate(fields, f)] as const));
  const blockers = openBlocking(report, detail.skips).sort((a, b) => {
    const rank = (f: FindingDto) => {
      const hit = positions.get(f)?.[0];
      return hit ? fields.findIndex(x => x.name === hit.name && x.index === hit.index) + hit.start / (hit.text.length + 1) : Infinity;
    };
    return rank(a) - rank(b);
  });
  const active = currentFinding && report?.findings.includes(currentFinding)
    ? currentFinding : blockers[Math.min(cursor, blockers.length - 1)];
  function goTo(hit: Location, trigger?: HTMLButtonElement) {
    if (!returnPoint) setReturnPoint({
      y: window.scrollY, part: selected,
      focus: trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null),
    });
    setChecksOpen(false);
    setSelected(hit.part);
    if (hit.part === "head") setExpanded(true);
    requestAnimationFrame(() => {
      const found = focusLocation(hit);
      setLocationError(!found);
      if (!found && !panel.current?.getClientRects().length) setChecksOpen(true);
      const row = panel.current?.querySelector<HTMLElement>("[data-active]");
      const scroller = row?.closest<HTMLElement>("[data-rail-scroll]");
      if (row && scroller) {
        const rect = row.getBoundingClientRect(), bounds = scroller.getBoundingClientRect();
        if (rect.top < bounds.top || rect.bottom > bounds.bottom) scroller.scrollTop += rect.top - bounds.top - 8;
      }
    });
  }
  function navigate(f: FindingDto, trigger?: HTMLButtonElement) {
    setLocationError(false);
    setHitIndex(0);
    setCurrentFinding(f);
    setCursor(Math.max(0, blockers.indexOf(f)));
    const hits = positions.get(f) ?? [];
    setShowChoices(hits.length !== 1);
    if (hits.length === 1) goTo(hits[0], trigger);
    else if (!panel.current?.getClientRects().length) setChecksOpen(true);
    else requestAnimationFrame(() => panel.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" }));
  }
  const at = active ? blockers.indexOf(active) : -1;
  const choices = active && showChoices && currentFinding === active ? positions.get(active) : null;
  function chooseHit(i: number) {
    if (!choices?.[i]) return;
    setHitIndex(i);
    goTo(choices[i]);
  }
  const navigation = <div className="flex min-w-0 flex-col gap-1">
    {choices && choices.length > 1 ? (
      <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
        <button type="button" className="btn btn-sm" onClick={() => chooseHit(nextHit(choices.length, hitIndex, -1))}>Trước</button>
        <span>Vị trí {hitIndex + 1}/{choices.length}</span>
        <button type="button" className="btn btn-sm" onClick={() => chooseHit(nextHit(choices.length, hitIndex, 1))}>Sau</button>
      </div>
    ) : blockers.length > 0 ? (
    <div className="flex items-center justify-between gap-2 text-sm">
      <button type="button" className="btn btn-sm" disabled={at <= 0} onClick={() => navigate(blockers[at - 1])}>Trước</button>
      <span className="tabular-nums">{at < 0 ? `${blockers.length} lỗi chặn` : `${at + 1} / ${blockers.length}`}</span>
      <button type="button" className="btn btn-sm" disabled={at >= blockers.length - 1} onClick={() => navigate(blockers[at + 1])}>Sau</button>
    </div>
    ) : report && !returnPoint && <p role="status" className="text-sm text-ok">Không còn lỗi chặn.</p>}
    {returnPoint && <button type="button" className="link self-start text-sm" onClick={() => {
      setSelected(returnPoint.part);
      setChecksOpen(false);
      setCurrentFinding(undefined);
      setReturnPoint(null);
      requestAnimationFrame(() => {
        window.scrollTo({ top: returnPoint.y, behavior: "instant" });
        const trigger = returnPoint.focus?.isConnected && returnPoint.focus.getClientRects().length
          ? returnPoint.focus : document.querySelector<HTMLElement>("[data-review-trigger]");
        trigger?.focus({ preventScroll: true });
      });
    }}>↩ Quay lại chỗ đọc</button>}
  </div>;
  const controls = {
    navigate, active, positions, navigation: (
      <>
        {navigation}
        {active && (locationError || choices?.length === 0) && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>{findingField(fields, active)?.label ?? "Bài viết"} · Chưa xác định được vị trí.</span>
            <button type="button" className="btn btn-sm" onClick={() => void checkDraft(false).then(() => {
              setLocationError(false);
              setCurrentFinding(undefined);
            }).catch(cause => setError(errorMessage(cause)))}>Kiểm tra lại</button>
          </div>
        )}
        {autosave.state === "failed" && <p role="alert" className="text-sm text-danger">Chưa lưu được. Hãy thử lưu lại trước khi xử lý lỗi.</p>}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        {fixError && <p role="alert" className="text-sm text-danger">{fixError}</p>}
      </>
    ),
    choices: choices && (choices.length ? (
      <div className="mt-2 grid gap-2">
        <strong>Chọn vị trí cần xem</strong>
        {choices.map((hit, i) => (
          <button key={i} type="button" className="link text-left" onClick={() => chooseHit(i)}>
            {i + 1}. {hit.label} · …{hit.text.slice(Math.max(0, hit.start - 24), hit.end + 24)}…
          </button>
        ))}
      </div>
    ) : <p role="status" className="mt-2 text-muted">{active?.quote ? "Đoạn này đã thay đổi. Hãy lưu để cập nhật lỗi." : "Lỗi áp dụng cho cả bài. Xem yêu cầu ở trên và chỉnh các mục liên quan."}</p>),
  };

  function actions(finding: FindingDto) {
    const hits = positions.get(finding) ?? [];
    const hit = hits[0];
    const index = hit?.name === "intro" ? INTRO : hit?.index;
    const precise = finding.target || finding.ruleId === "WR-23" || finding.ruleId === "WR-68";
    const span = hit && precise ? paragraphRange(hit.text, hit.start, hit.end) : { start: 0, end: hit?.text.length ?? 0 };
    const key = `${index}:${span.start}:${span.end}`;
    const running = pending.includes(key);
    const existing = index == null ? undefined : fixes[index];
    const proposed = existing && (!existing.edits || existing.edits.some(e => e.start < span.end && e.end > span.start));
    const overlaps = pending.some(id => {
      const [part, start, end] = id.split(":").map(Number);
      return part === index && start < span.end && end > span.start;
    });
    const locked = autosave.state !== "saved" || stream.busy || fixStream.busy || (!!finding.quote && (hits.length !== 1 || hits[0].approximate === true));
    const skipped = detail.skips.some((s) => sameSkip(finding, s, report?.findings));
    return (
      <>
        {!skipped && finding.quote && hits.length === 1 && !hits[0].approximate && ["section", "intro"].includes(hits[0].name) && finding.ruleId !== "WR-24" && (
          <>
            {running ? (
              <button type="button" className={button} onClick={() => requests.current.get(key)?.abort()}>
                <span className="spinner" aria-hidden="true" /> Đang sửa · Dừng
              </button>
            ) : (
              <button type="button" className={button} disabled={locked || overlaps || proposed || index == null}
                onClick={() => { if (index != null) void fixOne(finding, index, span, key); }}>
                {proposed ? "Đã có đề xuất" : overlaps ? "Đang sửa mục này" : "AI sửa"}
              </button>
            )}
            {issues[key] && !running && <span role="alert" className="text-sm text-danger">{issues[key]}</span>}
          </>
        )}
        <SkipActions detail={detail} finding={finding} patch={patch} fail={setError} disabled={locked} draftVersionId={detail.draftVersionId} />
      </>
    );
  }

  // While the first version is being written there is no document yet: the outline gives the shape.
  const planned = detail.outline?.outline.sections.map((s) => ({ heading: s.heading, level: s.level, text: "" }));
  const sections: { heading: string; level: 2 | 3; text: string }[] = (drafting && whole ? planned : doc?.draft.sections) ?? planned ?? [];
  const fixCount = Object.keys(fixes).length;
  const fixN = blockers.filter(f => {
    const hits = positions.get(f) ?? [];
    return f.ruleId !== "WR-24" && f.quote && hits.length === 1 && !hits[0].approximate && ["intro", "section"].includes(hits[0].name);
  }).length;
  const missing = missingCount(doc);
  const unwritten = unwrittenParts(doc);
  const liveParts = Object.values(live);
  const doneParts = liveParts.filter((p) => p.state !== "writing").length;
  const specQuotes = (report?.findings ?? []).filter((f) => f.ruleId === "WR-62" && f.quote).map((f) => f.quote as string);

  // Once the draft is written the page becomes a workspace: the list, the whole article, the score column.
  const workspace = Boolean(doc) && !drafting;
  const closing = useLoad(ArticleClosingSchema, `${base}/closing?version=${detail.draftVersionId ?? 0}`);
  const seoItems = () => doc
    ? seoCheck(doc, doc.draft.focusKeyword, {
        terms: detail.outline?.outline.sections.map((s) => s.terms),
        longTail: detail.outline?.brief.keywordSet.longTail.map((k) => k.keyword),
        images: detail.images,
        sourceLinks: closing.data?.sources.filter((source) => source.official).length,
      })
    : [];
  const keywords = () => doc
    ? keywordUsage(doc, doc.draft.focusKeyword, detail.outline?.outline.sections ?? [], detail.outline?.brief.keywordSet.longTail.map((k) => k.keyword) ?? [])
    : [];
  const jump = (id: NavId) => {
    setSelected(id);
    document.getElementById(partId(id))?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length;
  const navItems: NavItem[] = (() => {
    if (!doc) return [];
    const of = (id: NavId) => {
      const found = [...positions].filter(([f, hits]) => hits.length === 1 && hits[0].part === id && !detail.skips.some(s => sameSkip(f, s, report?.findings)));
      return { blockers: found.filter(([f]) => f.level !== "W").length, advice: found.filter(([f]) => f.level === "W").length };
    };
    return [
      { id: "head" as const, label: "Tiêu đề và meta", ...of("head") },
      { id: INTRO, label: "Sapo (mở bài)", words: wordsIn(doc.draft.intro), ...of(INTRO) },
      ...doc.draft.sections.map((x, i) => ({ id: i, label: x.heading, words: wordsIn(x.text), indent: x.level === 3, ...of(i) })),
      { id: "faq" as const, label: `Câu hỏi thường gặp (${doc.faq.length})`, ...of("faq") },
    ];
  })();

  function highlightsFor(text: string): Highlight[] {
    const marks: Highlight[] = specQuotes.filter((q) => text.includes(q)).map((q) => ({ quote: q, kind: "spec" }));
    for (const m of text.matchAll(/\[CẦN BỔ SUNG[^\]]*\]/g)) marks.push({ quote: m[0], kind: "missing", offset: m.index });
    return marks;
  }

  /** Findings that quote this text, minus those the user let pass and the two kinds already drawn as marks. */
  function findingsFor(text: string, index: number): FindingDto[] {
    return (report?.findings ?? []).filter((f) => f.quote && f.ruleId !== "WR-62" && f.ruleId !== "WR-24" && text.includes(f.quote) && positions.get(f)?.length === 1 && positions.get(f)?.[0].part === index && !detail.skips.some((s) => sameSkip(f, s, report?.findings)));
  }

  const fillPending = useRef(false);
  const fillQueue = useRef(false);
  const skippedFills = useRef(new Map<number, number>());
  const fillSession = useRef<{ index: number; quote: string; info: string; remaining: number[] } | null>(null);
  const [fillBusy, setFillBusy] = useState(false);
  const [fillOffer, setFillOffer] = useState<{ index: number; quote: string; info: string; remaining: number[] } | null>(null);

  function requestFill(index: number, quote: string, info: string, offset?: number) {
    const text = textAt(index);
    const at = offset ?? text.indexOf(quote);
    if (at < 0 || text.slice(at, at + quote.length) !== quote) return;
    const sentence = sentenceAround(text, quote, at);
    const start = text.lastIndexOf(sentence, at);
    if (start < 0 || start + sentence.length < at + quote.length) return;
    const normalizedStart = text.slice(0, start).replace(/\r\n?/g, "\n").length;
    const normalizedSentence = sentence.replace(/\r\n?/g, "\n");
    return aiEdit(index, normalizedSentence, "fill", info, {
      start: normalizedStart, end: normalizedStart + normalizedSentence.length,
    }, quote);
  }

  async function fillMissing(index: number, quote: string, info: string, offset?: number) {
    if (fillPending.current || stream.busy || proposal) return false;
    fillPending.current = true;
    setFillBusy(true);
    setEditError(null);
    setFillOffer(null);
    const before = textAt(index);
    try {
      const latest = await callBe(ArticleDetailSchema, base);
      if (textAt(index) !== before || !before.includes(quote)) {
        setEditError({ index, message: "Mục đã đổi. Hãy chọn lại chỗ cần bổ sung." });
        return false;
      }
      const facts = appendFact(latest.facts, factLine(quote, info));
      if (facts === null) {
        setEditError({ index, message: "Ô thông tin Hupuna đã đầy, hãy rút gọn trong mục Thông tin của Hupuna" });
        return false;
      }
      if (facts !== latest.facts) {
        await callBe(ArticleDetailSchema, base + "/facts", jsonBody("PUT", { facts, competitorRunId: latest.competitorRunId }));
      }
      patch({ facts });
      fillQueue.current = false;
      fillSession.current = { index, quote, info, remaining: [] };
      const proposed = await requestFill(index, quote, info, offset);
      if (!proposed) fillSession.current = null;
      return !!proposed;
    } catch (cause) {
      fillSession.current = null;
      setEditError({ index, message: errorMessage(cause) });
      return false;
    } finally {
      fillPending.current = false;
      setFillBusy(false);
    }
  }

  async function nextFill(session: NonNullable<typeof fillSession.current>) {
    const [index, ...remaining] = session.remaining;
    if (index === undefined) return;
    const text = textAt(index);
    let offset = text.indexOf(session.quote);
    for (let skip = skippedFills.current.get(index) ?? 0; skip > 0 && offset >= 0; skip--) {
      offset = text.indexOf(session.quote, offset + session.quote.length);
    }
    if (offset < 0) return nextFill({ ...session, remaining });
    fillSession.current = { ...session, index, remaining };
    if (!(await requestFill(index, session.quote, session.info, offset))) fillSession.current = null;
  }

  function finishFill(index: number, accepted: boolean) {
    const session = fillSession.current;
    if (!session || session.index !== index) return;
    fillSession.current = null;
    if (session.remaining.length) {
      if (!accepted) skippedFills.current.set(index, (skippedFills.current.get(index) ?? 0) + 1);
      void nextFill(session);
    } else if (accepted && !fillQueue.current && docRef.current) {
      const current = docRef.current.draft;
      const texts: Record<number, string> = { [INTRO]: current.intro };
      current.sections.forEach((section, i) => { texts[i] = section.text; });
      const remaining = samePlaceholders(texts, session.quote, index)
        .flatMap(i => Array<number>(texts[i].split(session.quote).length - 1).fill(i));
      if (remaining.length) setFillOffer({ ...session, remaining });
    } else {
      fillQueue.current = false;
    }
  }

  const fixAll = () => runFixStream(`${base}/draft/fix`, { ruleId: null, quote: null, expectedVersionId: detail.draftVersionId }, "fix");
  const dropMissing = () => runFixStream(`${base}/draft/drop-missing`, { quote: null }, "drop");

  function part(index: number) {
    const section = index === INTRO ? null : sections[index];
    const livePart = live[index];
    const docText = index === INTRO ? (doc?.draft.intro ?? "") : (section?.text ?? "");
    const text = drafting ? (edited[index] ?? (livePart ? livePart.text : docText)) : docText;
    return (
      <Fragment key={index}>
        {fillOffer?.index === index && fillPrompt}
        <DraftSection
          title={section ? section.heading : "Sapo (mở bài)"}
          badge={section ? `H${section.level}` : "Sapo"}
          text={text.replace(/\r\n?/g, "\n")}
          incomplete={doc?.incomplete.includes(index) ?? false}
          live={livePart}
          busy={stream.busy || !doc}
          preview={proposal?.index === index ? {
            ...proposal, before: proposal.before.replace(/\r\n?/g, "\n"), text: proposal.text.replace(/\r\n?/g, "\n"),
          } : null}
          fix={fixes[index] ?? null}
          fixing={pending.some(id => id.startsWith(`${index}:`))}
          acceptFix={() => acceptFix(index)}
          discardFix={() => setFixes((all) => dropProposal(all, index))}
          change={(t) => (drafting ? editLive(index, t) : setText(index, t))}
          rewrite={() => window.confirm("Viết lại mục này? Bản hiện tại vẫn còn trong lịch sử.") && write(`draft/sections/${index}/regenerate`, {})}
          edit={(selection, action, instruction, span) => { void aiEdit(index, selection, action, instruction, span); }}
          editError={editError?.index === index ? editError.message : null}
          selectionConflict={editError?.index === index && editError.conflict}
          undo={undo?.index === index && undo.after === doc ? () => {
            if (docRef.current === undo.after) change(undo.before);
          } : undefined}
          accept={() => {
            if (doc && proposal?.done && proposal.index === index && proposal.before === textAt(index) && version.current === proposal.versionId && doc === docRef.current) {
              const after = withText(doc, index, proposal.text, proposal.claims);
              setFixes(all => dropProposal(all, index));
              change(after);
              setUndo({ index, before: doc, after });
              setProposal(null);
              finishFill(index, true);
            } else {
              fillSession.current = null;
              setEditError({ index, message: "Mục này đã thay đổi. Hãy yêu cầu AI sửa lại." });
              setProposal(null);
            }
          }}
          discard={() => { cancelEdit(); finishFill(index, false); }}
          highlights={drafting ? undefined : highlightsFor(text)}
          findings={drafting ? undefined : findingsFor(text, index)}
          findingActions={actions}
          fill={fillBusy || stream.busy ? undefined : (quote, info, offset) => fillMissing(index, quote, info, offset)}
          drop={stream.busy || anyFix ? undefined : (quote) => runFixStream(`${base}/draft/drop-missing`, { quote }, "drop")}
        />
      </Fragment>
    );
  }

  // The bar above the article owns the buttons; this tab fills it through a portal.
  const slot = useSyncExternalStore(
    () => () => {},
    () => document.getElementById(ACTION_SLOT),
    () => null,
  );
  const saveSlot = useSyncExternalStore(
    () => () => {},
    () => document.getElementById(SAVE_SLOT),
    () => null,
  );
  const statusText = pending.length ? `Đang sửa ${pending.length} đoạn` : stream.busy || anyFix ? "AI đang chạy" : doc ? SAVE_LABEL[autosave.state] : "";

  const fillPrompt = fillOffer && (
    <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
      <span>Còn {fillOffer.remaining.length} chỗ giống vậy. Điền luôn?</span>
      <button type="button" className="link" disabled={stream.busy || fillBusy} onClick={() => {
        setFillOffer(null);
        fillQueue.current = true;
        skippedFills.current.clear();
        void nextFill(fillOffer);
      }}>Điền luôn</button>
      <button type="button" className="link" onClick={() => setFillOffer(null)}>Thôi</button>
    </div>
  );
  const points = reviewPoints(report, detail.skips);
  const mustCount = points.filter((p) => p.kind !== "check").length;
  useEffect(() => {
    firstPoint.current = () => { if (points[0] && points[0].kind !== "check") navigate(points[0].finding); };
  });
  const adviceCount = (report?.findings ?? []).filter((f) => f.level === "W" && !detail.skips.some((s) => sameSkip(f, s, report?.findings))).length;
  const aiIdle = autosave.state === "saved" && !stream.busy && !anyFix;
  const scorePanel = () => doc && (
    <ScorePanel autoFixed={doc.autoFixed} controls={controls} items={seoItems()} report={report} skips={detail.skips}
      words={draftStats(doc)?.words ?? 0}
      plannedWords={(detail.outline?.outline.sections ?? []).reduce((n, s) => n + s.targetWords, 0)}
      keywords={keywords()} jump={(id) => { setChecksOpen(false); requestAnimationFrame(() => jump(id)); }}
      sections={sections.length} judge={() => checkDraft(true)} actions={actions} />
  );
  const railPanel = doc && (
    <div className="rail-panel">
      <SlidingTabs label="Bên cạnh bài viết" value={railTab} onChange={setRailTab} tabs={[
        { id: "checks", label: "Cần xem", badge: points.length || undefined, badgeLabel: `${points.length} chỗ cần xem` },
        { id: "chat", label: "Trợ lý AI" },
      ]} />
      {/* Stays mounted, so an answer on its way is not lost when looking at the checks. */}
      <div className={railTab === "chat" ? "contents" : "hidden"}>
        <DraftChat articleId={detail.id} doc={doc} disabled={stream.busy || anyFix} before={autosave.flush} accept={change} />
      </div>
      {railTab === "checks" && (
        <div data-rail-scroll="" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto [scrollbar-width:thin]">
          <ReviewPoints articleId={detail.id} points={points} active={active === currentFinding ? active : undefined} navigate={navigate} actions={actions} choices={controls.choices} />
          {(fixN > 0 || missing > 0) && (
            <div className="flex flex-wrap gap-2">
              {fixN > 0 && <button type="button" className={`${button} btn-sm`} disabled={!aiIdle} onClick={() => fixAll()}>AI sửa {fixN} lỗi</button>}
              {missing > 0 && <button type="button" className={`${button} btn-sm`} disabled={!aiIdle} onClick={() => dropMissing()}>AI viết lại, bỏ {missing} chỗ thiếu</button>}
            </div>
          )}
          <details className="review-more" open={detailed} onToggle={(e) => setDetailed(e.currentTarget.open)}>
            <summary>Kiểm tra chi tiết{adviceCount > 0 && <span>{adviceCount} gợi ý, không bắt buộc</span>}</summary>
            {detailed && <div className="pt-3">{scorePanel()}</div>}
          </details>
        </div>
      )}
    </div>
  );

  const head = (part: Partial<DraftDoc["draft"]>) => doc && change({ ...doc, draft: { ...doc.draft, ...part } });
  const faq = (next: DraftDoc["faq"]) => doc && change({ ...doc, faq: next });

  return (
    <div className="flex flex-col gap-4">
      {saveSlot && statusText && createPortal(
        <span role="status" title={statusText} data-save-state={stream.busy || anyFix ? "saving" : autosave.state}>
          <span>{statusText}</span>
          {(stream.busy || anyFix) && <Elapsed />}
        </span>, saveSlot,
      )}
      {autosave.state === "failed" && (
        <button type="button" className="btn self-start" onClick={() => void autosave.flush()}>Thử lưu lại</button>
      )}
      {!doc && !stream.busy && (
        <div className="flex flex-wrap items-center gap-2 self-start">
          <button type="button" className={primary} onClick={() => write("draft/generate", {})}>Viết bài</button>
          <ModelPicker kind="writing" compact />
        </div>
      )}
      {unwritten.length > 0 && !stream.busy && (
        <section className="card flex flex-col gap-2" aria-label="Bài viết dở">
          <p className="font-semibold">Bài viết dở, còn thiếu {unwritten.length} phần</p>
          <p className="text-sm text-muted">{unwritten.join(" · ")}</p>
          {detail.runError && <p role="alert" className="text-sm text-danger">AI dừng vì: {detail.runError}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={primary} disabled={anyFix} onClick={() => write("draft/generate", { resume: true })}>Viết nốt phần thiếu</button>
            <ModelPicker kind="writing" compact />
          </div>
        </section>
      )}
      {slot &&
        createPortal(
          <>
            {stream.busy && (
              <button type="button" className={`${button} whitespace-nowrap`} onClick={proposal ? cancelEdit : stream.abort}>
                Dừng
              </button>
            )}
            {doc && (
              <details className="menu">
                <summary className={`${button} btn-sm whitespace-nowrap`}>Nhờ AI làm lại</summary>
                <div>
                  <button
                    type="button"
                    disabled={stream.busy || anyFix}
                    onClick={(e) => {
                      e.currentTarget.closest("details")?.removeAttribute("open");
                      runFixStream(`${base}/draft/review`, {}, "review");
                    }}
                  >
                    <span className="font-medium">Rà lại cả bài</span>
                    <span className="text-muted">AI đọc cả bài và đề xuất sửa</span>
                  </button>
                  <button
                    type="button"
                    disabled={stream.busy}
                    onClick={(e) => {
                      e.currentTarget.closest("details")?.removeAttribute("open");
                      if (window.confirm("Viết lại cả bài? Bản hiện tại vẫn còn trong lịch sử.")) write("draft/generate", {});
                    }}
                  >
                    <span className="font-medium">Viết lại cả bài</span>
                    <span className="text-muted">Bản hiện tại vẫn còn trong lịch sử</span>
                  </button>
                </div>
              </details>
            )}
          </>,
          slot,
        )}
      <section className="flex flex-col gap-3 empty:hidden">
        {fixStream.busy && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <TaskLoading
                label={fixMessage || (reviewing ? "AI đang rà cả bài…" : "AI đang chuẩn bị đề xuất sửa…")}
                detail={reviewing ? "Đề xuất sẽ hiện ở từng mục để bạn xem và chọn." : "Bản hiện tại được giữ nguyên cho đến khi bạn nhận đề xuất."}
              />
            </div>
            <button type="button" className={button} onClick={fixStream.abort}>
              Dừng
            </button>
          </div>
        )}
        {fixCount >= 2 && (
          <button type="button" className={`${primary} self-start`} disabled={pending.length > 0} onClick={acceptAllFixes}>
            Nhận tất cả ({fixCount})
          </button>
        )}
        {!anyFix && manual > 0 && <p className="text-sm text-muted">{manual} lỗi cần sửa tay, xem bảng quy tắc.</p>}
        {drafting && (
          <TaskLoading
            label={message || "AI đang viết bài…"}
            detail={liveParts.length > 0 ? `${doneParts}/${liveParts.length} phần đã hoàn tất.` : "Nội dung sẽ hiện trong từng mục khi AI bắt đầu viết."}
            progress={liveParts.length > 0 && doneParts > 0 ? (doneParts / liveParts.length) * 100 : undefined}
          />
        )}
        {error && <Problem message={error} />}
        {fixError && <Problem message={fixError} />}
      </section>

      {workspace && !checksOpen && (
        <div className="draft-mobile-jumps">
          <button type="button" className="btn btn-sm" data-review-trigger="" onClick={() => { setRailTab("checks"); setChecksOpen(true); }}>
            Cần xem{points.length > 0 && <span className={`tabular-nums ${mustCount ? "text-danger" : "text-muted"}`}>{points.length}</span>}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => { setRailTab("chat"); setChecksOpen(true); }}>Trợ lý AI</button>
          {returnPoint && navigation}
        </div>
      )}
      <div className={workspace ? "draft-workspace items-start gap-4" : "flex flex-col gap-4"}>
        {workspace && <SectionNav items={navItems} selected={selected} select={jump} />}
        <div className="flex min-w-0 flex-col gap-4">
          <article className={`draft-article card mx-auto flex w-full ${comparison?.peerLabel ? "max-w-none" : "max-w-[84ch]"} flex-col gap-8 px-4 py-5 sm:px-6 md:py-8`}>
          {doc && !drafting && (
            <div id={partId("head")} className="flex flex-col gap-5 scroll-mt-48">
              <GooglePreview expanded={expanded} onExpand={setExpanded} title={doc.draft.title} meta={doc.draft.meta} slug={doc.draft.slug}>
              <section className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold">Title SEO</span>
                    <Counter text={doc.draft.title} range={LIMITS.title} />
                  </span>
                  <input
                    type="text"
                    className={`${field} text-base font-semibold`}
                    data-jump="title" value={doc.draft.title}
                    onChange={(e) => head({ title: e.target.value })}
                  />
                </label>
                <Ideas articleId={detail.id} field="title" before={autosave.flush} use={(o) => head({ title: o.text })} />
                <label className="flex flex-col gap-1 text-sm">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold">Meta description</span>
                    <Counter text={doc.draft.meta} range={LIMITS.meta} />
                  </span>
                  <textarea rows={3} className={field} data-jump="meta" value={doc.draft.meta} onChange={(e) => head({ meta: e.target.value })} />
                </label>
                <Ideas articleId={detail.id} field="meta" before={autosave.flush} use={(o) => head({ meta: o.text })} />
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-semibold">Đường dẫn (slug)</span>
                  <input type="text" className={field} data-jump="slug" value={doc.draft.slug} onChange={(e) => head({ slug: e.target.value })} />
                </label>
              </section>
              </GooglePreview>

              <section className="flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span className="badge badge-blue">H1</span>
                      <span className="font-semibold">Tiêu đề bài viết (H1 trên trang)</span>
                    </span>
                    <Counter text={(doc.draft.h1 ?? "").trim() || doc.draft.title} range={LIMITS.h1} />
                  </span>
                  <input
                    type="text"
                    className={`${field} text-lg font-semibold`}
                    data-jump="h1" value={doc.draft.h1 ?? ""}
                    placeholder={doc.draft.title || "Nhập tiêu đề H1 hiển thị đầu bài viết..."}
                    onChange={(e) => head({ h1: e.target.value })}
                  />
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span>
                    {(doc.draft.h1 ?? "").trim()
                      ? "Hiển thị làm tiêu đề H1 đầu bài viết (độc lập với Title SEO trên Google)."
                      : "Đang dùng giống Title SEO — nhập vào đây nếu muốn đặt H1 riêng cho bài viết."}
                  </span>
                  {!(doc.draft.h1 ?? "").trim() && doc.draft.title.trim() ? (
                    <button
                      type="button"
                      className="font-medium text-accent hover:underline"
                      onClick={() => head({ h1: doc.draft.title })}
                    >
                      Lấy từ Title SEO để sửa
                    </button>
                  ) : (doc.draft.h1 ?? "").trim() !== doc.draft.title.trim() && doc.draft.title.trim() ? (
                    <button
                      type="button"
                      className="font-medium text-accent hover:underline"
                      onClick={() => head({ h1: doc.draft.title })}
                    >
                      Đồng bộ theo Title SEO
                    </button>
                  ) : null}
                </div>
              </section>
            </div>
          )}

          <fieldset disabled={stream.busy && !drafting && !proposal} className="flex min-w-0 flex-col gap-8">
            <div id={partId(INTRO)} className="scroll-mt-48">
              {part(INTRO)}
            </div>
            {sections.map((_, i) => (
              <div key={i} id={partId(i)} data-writing-section-id={comparison?.sectionIds[i]} className="scroll-mt-48">
                {comparison ? (
                  <CompareSection sectionId={comparison.sectionIds[i] ?? ""} peerLabel={comparison.peerLabel} peerSections={comparison.peerSections}>
                    {part(i)}
                  </CompareSection>
                ) : part(i)}
              </div>
            ))}
          </fieldset>

          {doc && !drafting && (
            <section id={partId("faq")} className="flex scroll-mt-48 flex-col gap-3">
              <h2 className="text-2xl font-semibold">Câu hỏi thường gặp</h2>
              {doc.faq.map((item, i) => (
                <div key={i} className="flex flex-col gap-2 rounded-lg border border-line p-2">
                  <input
                    type="text"
                    aria-label={`Câu hỏi ${i + 1}`}
                    className={`${field} font-medium`}
                    data-jump="faqQuestion" data-row={i} value={item.question}
                    onChange={(e) => faq(doc.faq.map((f, n) => (n === i ? { ...f, question: e.target.value } : f)))}
                  />
                  <textarea
                    rows={3}
                    aria-label={`Trả lời ${i + 1}`}
                    className={`${field} [field-sizing:content]`}
                    data-jump="faqAnswer" data-row={i} value={item.answer}
                    onChange={(e) => faq(doc.faq.map((f, n) => (n === i ? { ...f, answer: e.target.value } : f)))}
                  />
                  <button type="button" className="link self-end" onClick={() => faq(doc.faq.toSpliced(i, 1))}>
                    Xóa câu hỏi
                  </button>
                </div>
              ))}
              <button type="button" className={`${button} self-start`} onClick={() => faq([...doc.faq, { question: "", answer: "" }])}>
                Thêm câu hỏi
              </button>
            </section>
          )}
          {doc && !drafting && <ArticleClosingBlocks data={closing.data} />}
          </article>
          {doc && !drafting && <LinkPanel base={base} doc={doc} draftVersionId={detail.draftVersionId} flush={autosave.flush} busy={stream.busy || anyFix} saveLinks={saveLinks} />}
        </div>
        {workspace && doc && (
          <div ref={panel} tabIndex={-1} className="draft-score-panel">
            {!checksOpen && railPanel}
          </div>
        )}
      </div>
      {checksOpen && doc && !drafting && (
        <SidePanel title={railTab === "chat" ? "Trợ lý AI" : "Cần xem trước khi duyệt"} close={() => setChecksOpen(false)}>
          {railPanel}
        </SidePanel>
      )}
    </div>
  );
});

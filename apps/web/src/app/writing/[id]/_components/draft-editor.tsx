"use client"; // the article tab: watch all parts being written in parallel, edit finished ones, ask the AI, fix rule findings

import {
  OutlineSavedSchema,
  RuleReportSchema,
  type DraftDoc,
  type DraftLink,
  type FindingDto,
  type IdeaOption,
  type RuleReportDto,
} from "@seo/shared";
import { ArticleDetailSchema, type ArticleDetail } from "../../_utils/article-contract";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { useStream } from "@/lib/use-stream";
import { button, field, primary, Problem, TaskLoading } from "../../../_components/ui";
import { aiFixCount, applyEvent, INTRO, mergeUserEdits, missingCount, openBlocking, refineNotice, type StreamState } from "../_utils/draft-stream";
import { keywordUsage } from "../_utils/keyword-usage";
import { isStale, textsOf } from "../_utils/links";
import { countByPart } from "../_utils/overview";
import { seoCheck } from "../_utils/seo-check";
import { draftStats, writeProgress, type WriteProgress } from "../_utils/steps";
import { SAVE_LABEL, useAutosave } from "../_utils/use-autosave";
import { ACTION_SLOT } from "./article-header";
import { Counter, LIMITS } from "./counter";
import { DraftSection, type Highlight } from "./draft-section";
import { GooglePreview } from "./google-preview";
import { Ideas } from "./ideas";
import { LinkPanel } from "./link-panel";
import { RulePanel } from "./rule-panel";
import type { EditAction, Preview } from "./selection-menu";
import { SectionNav, type NavId, type NavItem } from "./section-nav";
import { ScorePanel } from "./score-panel";
import { SeoPanel } from "./seo-panel";
import { SidePanel } from "../../../research/[id]/_components/side-panel";
import { SkipActions } from "./skip-actions";
import { addProposal, dropProposal, type FixProposal, type FixProposals } from "../_utils/proposals";

type Claims = DraftDoc["draft"]["claims"];
type Proposal = Preview & { index: number; claims: Claims };
type Skips = ArticleDetail["skips"];

/** From this width the score column sits beside the article (Tailwind xl). */
const WIDE = "(min-width: 1280px)";
const partId = (id: NavId) => `part-${id}`;

const sameSkip = (finding: FindingDto, skip: { ruleId: string; quote: string | null }) => skip.ruleId === finding.ruleId && (skip.quote ?? "") === (finding.quote ?? "");
const addClaims = (claims: Claims, more: Claims) => [...claims, ...more.filter((m) => !claims.some((c) => c.sentence === m.sentence && c.sourceId === m.sourceId))];

/** Findings the AI cannot rewrite (no quote to work with), still open for the user to fix by hand. */
const manualCount = (report: RuleReportDto | null, skips: Skips) =>
  report ? report.findings.filter((f) => (f.level === "H" || f.level === "B") && !f.quote && !skips.some((s) => sameSkip(f, s))).length : 0;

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
function askReviewAfterRemount(articleId: number, versionId: number | null) {
  pendingReview = { articleId, versionId };
}
function reviewPending(articleId: number, versionId: number | null) {
  return pendingReview?.articleId === articleId && pendingReview.versionId === versionId;
}
function clearPendingReview(articleId: number, versionId: number | null) {
  if (reviewPending(articleId, versionId)) pendingReview = null;
}

type Props = {
  detail: ArticleDetail;
  /** Start writing as soon as the tab opens (right after the outline was approved). */
  autoStart: boolean;
  replace: (next: ArticleDetail, notice?: string) => void;
  saved: (draft: DraftDoc, report: RuleReportDto, versionId: number) => void;
  patch: (part: Partial<ArticleDetail>) => void;
  /** Goes up each time the user asks to see the checks (step bar, header reminder). */
  checksRequest: number;
  /** Tells the header card how far the AI has got (null when it is not writing). */
  onProgress: (progress: WriteProgress | null) => void;
};

export function DraftEditor({ detail, autoStart, replace, saved, patch, checksRequest, onProgress }: Props) {
  const base = `writing/articles/${detail.id}`;
  const [doc, setDoc] = useState(detail.draft);
  const [report, setReport] = useState(detail.draftReport);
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
  // A new request from the step bar opens the panel (state adjusted while rendering, not in an effect).
  const [seenRequest, setSeenRequest] = useState(checksRequest);
  if (checksRequest !== seenRequest) {
    setSeenRequest(checksRequest);
    // On wide screens the checks already sit in the right column.
    if (!window.matchMedia(WIDE).matches) setChecksOpen(true);
  }
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [fixes, setFixes] = useState<FixProposals>({});
  const [message, setMessage] = useState("");
  const [fixMessage, setFixMessage] = useState("");
  const [manual, setManual] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [fixError, setFixError] = useState<string | null>(null);
  const stream = useStream();
  const fixStream = useStream();
  const docRef = useRef<DraftDoc | null>(detail.draft);
  const reportRef = useRef<RuleReportDto | null>(detail.draftReport);
  const editedRef = useRef<Record<number, string>>({});

  const save = useCallback(
    async (next: DraftDoc) => {
      try {
        const got = await callBe(OutlineSavedSchema, `${base}/draft`, jsonBody("PUT", next));
        setReport(got.report);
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
  useEffect(() => stop, [stop]);
  useEffect(() => stopFixes, [stopFixes]);
  useEffect(() => {
    reportRef.current = report;
  }, [report]);

  function change(next: DraftDoc) {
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

  /** One streamed proposal run: draft/fix (one finding or all blocking ones) or draft/review (the whole article). */
  async function runFixStream(path: string, body: unknown, kind: "fix" | "review" | "drop") {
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
    setError(null);
    setProposal(null);
    fixStream.abort();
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
    await stream.run(`${base}/${path}`, body, (name, data) => {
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
        if (r.success) setReport(r.data);
        else setError("Dữ liệu chấm bài từ máy chủ không hợp lệ. Hãy bấm chấm lại.");
      }
      if (name === "error") failure = p.message ?? "AI lỗi, hãy thử lại";
      if (name === "done") {
        const d = ArticleDetailSchema.safeParse(p.detail);
        if (d.success) final = d.data;
        else failure = "Dữ liệu bài viết từ máy chủ không hợp lệ. Hãy tải lại trang.";
      }
    });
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
      if (next.draftVersionId !== detail.draftVersionId) return replace(next, failure);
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

  async function aiEdit(index: number, selection: string, action: EditAction, instruction: string | null) {
    setError(null);
    if (!(await autosave.flush())) return;
    setProposal({ index, text: "", claims: [], done: false });
    await stream.run(`${base}/draft/ai-edit`, { sectionIndex: index, selection: selection || null, action, instruction }, (name, data) => {
      const p = data as { text?: string; claims?: Claims; message?: string };
      if (name === "delta") setProposal((old) => old && { ...old, text: old.text + (p.text ?? "") });
      if (name === "proposal") setProposal({ index, text: p.text ?? "", claims: p.claims ?? [], done: true });
      if (name === "error") {
        setProposal(null);
        setError(p.message ?? "AI lỗi, hãy thử lại");
      }
    });
  }

  function setText(index: number, text: string, claims?: Claims) {
    if (!doc) return;
    setFixes((all) => dropProposal(all, index));
    change(withText(doc, index, text, claims));
  }

  function acceptFix(index: number) {
    const fix = fixes[index];
    if (!fix) return;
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
    const texts = textsOf(current);
    const next = { ...current, links: links.filter((l) => !isStale(l, texts)) };
    docRef.current = next;
    setDoc(next);
    setReport(got.report);
    saved(next, got.report, got.versionId);
  }

  async function judge() {
    if (!(await autosave.flush())) throw new Error("Chưa lưu được bài, hãy thử lại");
    const next = await callBe(RuleReportSchema, `${base}/draft/check`, jsonBody("POST", { useJudge: true }));
    setReport(next);
    patch({ draftReport: next });
  }

  function actions(finding: FindingDto) {
    const skipped = detail.skips.some((s) => sameSkip(finding, s));
    return (
      <>
        {!skipped && finding.quote && (
          <button type="button" className={button} disabled={stream.busy || fixStream.busy} onClick={() => runFixStream(`${base}/draft/fix`, { ruleId: finding.ruleId, quote: finding.quote ?? null }, "fix")}>
            AI sửa
          </button>
        )}
        <SkipActions detail={detail} finding={finding} patch={patch} fail={setError} disabled={stream.busy} />
      </>
    );
  }

  // While the first version is being written there is no document yet: the outline gives the shape.
  const planned = detail.outline?.outline.sections.map((s) => ({ heading: s.heading, level: s.level, text: "" }));
  const sections: { heading: string; level: 2 | 3; text: string }[] = (drafting && whole ? planned : doc?.draft.sections) ?? planned ?? [];
  const fixCount = Object.keys(fixes).length;
  const fixN = aiFixCount(report, detail.skips, doc?.draft ?? null);
  const missing = missingCount(doc);
  const liveParts = Object.values(live);
  const doneParts = liveParts.filter((p) => p.state !== "writing").length;
  const specQuotes = (report?.findings ?? []).filter((f) => f.ruleId === "WR-62" && f.quote).map((f) => f.quote as string);

  // Once the draft is written the page becomes a workspace: the list, the whole article, the score column.
  const workspace = Boolean(doc) && !drafting;
  const seoItems = doc
    ? seoCheck(doc, doc.draft.focusKeyword, {
        terms: detail.outline?.outline.sections.map((s) => s.terms),
        longTail: detail.outline?.brief.keywordSet.longTail.map((k) => k.keyword),
      })
    : [];
  const keywords = doc
    ? keywordUsage(doc, doc.draft.focusKeyword, detail.outline?.outline.sections ?? [], detail.outline?.brief.keywordSet.longTail.map((k) => k.keyword) ?? [])
    : [];
  const jump = (id: NavId) => {
    setSelected(id);
    document.getElementById(partId(id))?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const blockerCount = openBlocking(report, detail.skips).length;
  const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length;
  const navItems: NavItem[] = (() => {
    if (!doc) return [];
    const texts: Record<number, string> = { [INTRO]: doc.draft.intro, ...Object.fromEntries(doc.draft.sections.map((x, i) => [i, x.text])) };
    const found = countByPart(report, texts);
    const of = (i: number) => ({ blockers: found[i]?.blockers ?? 0, advice: found[i]?.advice ?? 0 });
    return [
      { id: "head" as const, label: "Tiêu đề và meta", blockers: 0, advice: 0 },
      { id: INTRO, label: "Sapo (mở bài)", words: wordsIn(doc.draft.intro), ...of(INTRO) },
      ...doc.draft.sections.map((x, i) => ({ id: i, label: x.heading, words: wordsIn(x.text), indent: x.level === 3, ...of(i) })),
      { id: "faq" as const, label: `Câu hỏi thường gặp (${doc.faq.length})`, blockers: 0, advice: 0 },
    ];
  })();

  function highlightsFor(text: string): Highlight[] {
    const marks: Highlight[] = specQuotes.filter((q) => text.includes(q)).map((q) => ({ quote: q, kind: "spec" }));
    for (const m of text.matchAll(/\[CẦN BỔ SUNG[^\]]*\]/g)) marks.push({ quote: m[0], kind: "missing" });
    return marks;
  }

  /** Findings that quote this text, minus those the user let pass and the two kinds already drawn as marks. */
  function findingsFor(text: string): FindingDto[] {
    return (report?.findings ?? []).filter((f) => f.quote && f.ruleId !== "WR-62" && f.ruleId !== "WR-24" && text.includes(f.quote) && !detail.skips.some((s) => sameSkip(f, s)));
  }

  function fillMissing(index: number, quote: string) {
    const answer = window.prompt(`Điền thông tin còn thiếu: ${quote}`)?.trim();
    if (!answer) return;
    setText(index, textAt(index).replace(quote, answer));
  }

  function part(index: number) {
    const section = index === INTRO ? null : sections[index];
    const livePart = live[index];
    const docText = index === INTRO ? (doc?.draft.intro ?? "") : (section?.text ?? "");
    const text = drafting ? (edited[index] ?? (livePart ? livePart.text : docText)) : docText;
    return (
      <DraftSection
        key={index}
        title={section ? section.heading : "Sapo (mở bài)"}
        badge={section ? `H${section.level}` : "Sapo"}
        text={text}
        incomplete={doc?.incomplete.includes(index) ?? false}
        live={livePart}
        busy={stream.busy || !doc}
        preview={proposal?.index === index ? proposal : null}
        fix={fixes[index] ?? null}
        acceptFix={() => acceptFix(index)}
        discardFix={() => setFixes((all) => dropProposal(all, index))}
        change={(t) => (drafting ? editLive(index, t) : setText(index, t))}
        rewrite={() => window.confirm("Viết lại mục này? Bản hiện tại vẫn còn trong lịch sử.") && write(`draft/sections/${index}/regenerate`, {})}
        edit={(selection, action, instruction) => aiEdit(index, selection, action, instruction)}
        accept={() => {
          if (proposal) setText(index, proposal.text, proposal.claims);
          setProposal(null);
        }}
        discard={() => setProposal(null)}
        highlights={drafting ? undefined : highlightsFor(text)}
        findings={drafting ? undefined : findingsFor(text)}
        findingActions={actions}
        fill={(quote) => fillMissing(index, quote)}
        drop={stream.busy || fixStream.busy ? undefined : (quote) => runFixStream(`${base}/draft/drop-missing`, { quote }, "drop")}
        extra={
          index === INTRO && doc && !drafting ? (
            <Ideas articleId={detail.id} field="sapo" before={autosave.flush} use={(o: IdeaOption) => setText(INTRO, o.text, o.claims)} />
          ) : undefined
        }
      />
    );
  }

  // The bar above the article owns the buttons; this tab fills it through a portal.
  const slot = useSyncExternalStore(
    () => () => {},
    () => document.getElementById(ACTION_SLOT),
    () => null,
  );

  const head = (part: Partial<DraftDoc["draft"]>) => doc && change({ ...doc, draft: { ...doc.draft, ...part } });
  const faq = (next: DraftDoc["faq"]) => doc && change({ ...doc, faq: next });

  return (
    <div className="flex flex-col gap-4">
      {slot &&
        createPortal(
          <>
            {!doc && (
              <button type="button" className={`${primary} whitespace-nowrap`} disabled={stream.busy} onClick={() => write("draft/generate", {})}>
                {stream.busy && <span className="spinner" aria-hidden="true" />}
                Viết bài
              </button>
            )}
            {doc && (
              <button type="button" className={`${fixN > 0 ? primary : button} whitespace-nowrap`} disabled={fixN === 0 || stream.busy || fixStream.busy} onClick={() => runFixStream(`${base}/draft/fix`, { ruleId: null, quote: null }, "fix")}>
                AI sửa lỗi chặn ({fixN})
              </button>
            )}
            {stream.busy && (
              <button type="button" className={`${button} whitespace-nowrap`} onClick={stream.abort}>
                Dừng
              </button>
            )}
            {doc && (
              <details className="menu">
                <summary className={`${button} whitespace-nowrap`}>Thêm ▾</summary>
                <div>
                  <button
                    type="button"
                    disabled={stream.busy || fixStream.busy}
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
                    className="xl:hidden"
                    onClick={(e) => {
                      e.currentTarget.closest("details")?.removeAttribute("open");
                      setChecksOpen(true);
                    }}
                  >
                    <span className="font-medium">Kiểm tra SEO{blockerCount > 0 ? ` (${blockerCount} lỗi chặn)` : ""}</span>
                    <span className="text-muted">Điểm, checklist và quy tắc</span>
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
                  {missing > 0 && (
                    <button
                      type="button"
                      disabled={stream.busy || fixStream.busy}
                      onClick={(e) => {
                        e.currentTarget.closest("details")?.removeAttribute("open");
                        runFixStream(`${base}/draft/drop-missing`, { quote: null }, "drop");
                      }}
                    >
                      <span className="font-medium">AI bỏ các chỗ thiếu ({missing})</span>
                      <span className="text-muted">Viết lại câu để không cần thông tin còn thiếu</span>
                    </button>
                  )}
                </div>
              </details>
            )}
            <span role="status" className="min-w-16 text-right text-sm whitespace-nowrap text-muted">
              {stream.busy ? message : fixStream.busy ? fixMessage : doc ? SAVE_LABEL[autosave.state] : ""}
              {autosave.state === "failed" && (
                <button type="button" className="btn" onClick={() => void autosave.flush()}>Thử lưu lại</button>
              )}
            </span>
          </>,
          slot,
        )}
      <section className="flex flex-col gap-3 empty:hidden">
        {missing > 0 && <p className="text-sm text-muted">Còn {missing} chỗ [CẦN BỔ SUNG] bạn tự điền.</p>}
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
          <button type="button" className={`${primary} self-start`} onClick={acceptAllFixes}>
            Nhận tất cả ({fixCount})
          </button>
        )}
        {!fixStream.busy && manual > 0 && <p className="text-sm text-muted">{manual} lỗi cần sửa tay, xem bảng quy tắc.</p>}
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

      <div className={workspace ? "draft-workspace items-start gap-4" : "flex flex-col gap-4"}>
        {workspace && <SectionNav items={navItems} selected={selected} select={jump} />}
        <div className="flex min-w-0 flex-col gap-4">
          <article className="draft-article card mx-auto flex w-full max-w-[84ch] flex-col gap-8 px-4 py-5 sm:px-6 md:py-8">
          {doc && !drafting && (
            <div id={partId("head")} className="scroll-mt-48">
              <GooglePreview title={doc.draft.title} meta={doc.draft.meta} slug={doc.draft.slug}>
              <section className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold">Title SEO</span>
                    <Counter text={doc.draft.title} range={LIMITS.title} />
                  </span>
                  <input
                    type="text"
                    className={`${field} text-base font-semibold`}
                    value={doc.draft.title}
                    onChange={(e) => head({ title: e.target.value })}
                  />
                </label>
                <Ideas articleId={detail.id} field="title" before={autosave.flush} use={(o) => head({ title: o.text })} />
                <label className="flex flex-col gap-1 text-sm">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold">Meta description</span>
                    <Counter text={doc.draft.meta} range={LIMITS.meta} />
                  </span>
                  <textarea rows={3} className={field} value={doc.draft.meta} onChange={(e) => head({ meta: e.target.value })} />
                </label>
                <Ideas articleId={detail.id} field="meta" before={autosave.flush} use={(o) => head({ meta: o.text })} />
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-semibold">Đường dẫn (slug)</span>
                  <input type="text" className={field} value={doc.draft.slug} onChange={(e) => head({ slug: e.target.value })} />
                </label>
              </section>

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
                    className={`${field} text-base font-semibold`}
                    value={doc.draft.h1 ?? ""}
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
              </GooglePreview>
            </div>
          )}

          <fieldset disabled={stream.busy && !drafting && !proposal} className="flex min-w-0 flex-col gap-8">
            <div id={partId(INTRO)} className="scroll-mt-48">
              {part(INTRO)}
            </div>
            {sections.map((_, i) => (
              <div key={i} id={partId(i)} className="scroll-mt-48">
                {part(i)}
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
                    value={item.question}
                    onChange={(e) => faq(doc.faq.map((f, n) => (n === i ? { ...f, question: e.target.value } : f)))}
                  />
                  <textarea
                    rows={3}
                    aria-label={`Trả lời ${i + 1}`}
                    className={`${field} [field-sizing:content]`}
                    value={item.answer}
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
          </article>
          {doc && !drafting && <LinkPanel base={base} doc={doc} flush={autosave.flush} busy={stream.busy || fixStream.busy} saveLinks={saveLinks} />}
        </div>
        {workspace && doc && (
          <div className="draft-score-panel">
            <ScorePanel
              items={seoItems}
              report={report}
              skips={detail.skips}
              words={draftStats(doc)?.words ?? 0}
              plannedWords={(detail.outline?.outline.sections ?? []).reduce((n, s) => n + s.targetWords, 0)}
              keywords={keywords}
              jump={jump}
              sections={sections.length}
              judge={judge}
              actions={actions}
            />
          </div>
        )}
      </div>
      {checksOpen && doc && (
        <SidePanel title="Kiểm tra SEO" close={() => setChecksOpen(false)}>
          <SeoPanel items={seoItems} go={(t) => { setChecksOpen(false); jump(t); }} sections={sections.length} />
          <RulePanel report={report} judge={judge} actions={actions} skips={detail.skips} />
        </SidePanel>
      )}
    </div>
  );
}

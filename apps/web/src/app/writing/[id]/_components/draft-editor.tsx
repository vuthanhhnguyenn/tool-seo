"use client"; // the article tab: watch it being written, edit it, ask the AI, fix rule findings

import {
  ArticleDetailSchema,
  ArticleSourceSchema,
  OutlineSavedSchema,
  RuleReportSchema,
  type ArticleDetail,
  type ArticleSource,
  type DraftDoc,
  type FindingDto,
  type IdeaOption,
  type RuleReportDto,
} from "@seo/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, jsonBody } from "@/lib/use-load";
import { useStream } from "@/lib/use-stream";
import { button, field, primary, Problem } from "../../../_components/ui";
import { seoCheck } from "../_utils/seo-check";
import { SAVE_LABEL, useAutosave } from "../_utils/use-autosave";
import { Counter, LIMITS } from "./counter";
import { DraftSection, type LivePart } from "./draft-section";
import { Ideas } from "./ideas";
import { RulePanel } from "./rule-panel";
import type { EditAction, Preview } from "./selection-menu";
import { SeoPanel } from "./seo-panel";
import { addProposal, dropProposal, type FixProposal, type FixProposals } from "../_utils/proposals";

const Sources = ArticleSourceSchema.array();
const INTRO = -1;

type Claims = DraftDoc["draft"]["claims"];
type Proposal = Preview & { index: number; claims: Claims };
type Skips = ArticleDetail["skips"];

const sameSkip = (finding: FindingDto, skip: { ruleId: string; quote: string | null }) => skip.ruleId === finding.ruleId && (skip.quote ?? "") === (finding.quote ?? "");
const addClaims = (claims: Claims, more: Claims) => [...claims, ...more.filter((m) => !claims.some((c) => c.sentence === m.sentence && c.sourceId === m.sourceId))];

const fixable = (finding: FindingDto) => (finding.level === "H" || finding.level === "B") && Boolean(finding.quote);
/** Findings the AI cannot rewrite (no quote to work with), still open for the user to fix by hand. */
const manualCount = (report: RuleReportDto | null, skips: Skips) =>
  report ? report.findings.filter((f) => (f.level === "H" || f.level === "B") && !f.quote && !skips.some((s) => sameSkip(f, s))).length : 0;
const needsFixes = (report: RuleReportDto | null, skips: Skips) => Boolean(report?.findings.some((f) => fixable(f) && !skips.some((s) => sameSkip(f, s))));

/** Replaces one part of the document and keeps its claims. */
function withText(doc: DraftDoc, index: number, text: string, claims?: Claims): DraftDoc {
  const draft = index === INTRO ? { ...doc.draft, intro: text } : { ...doc.draft, sections: doc.draft.sections.map((s, i) => (i === index ? { ...s, text } : s)) };
  return {
    ...doc,
    draft: claims ? { ...draft, claims: addClaims(draft.claims, claims) } : draft,
    incomplete: doc.incomplete.filter((i) => i !== index || !text.trim()),
  };
}

/** The editor remounts after a whole-article write; this asks for fixes once the new one is up. */
let pendingFixes: { articleId: number; versionId: number | null } | null = null;
function askFixesAfterRemount(articleId: number, versionId: number | null) {
  pendingFixes = { articleId, versionId };
}
function fixesPending(articleId: number, versionId: number | null) {
  return pendingFixes?.articleId === articleId && pendingFixes.versionId === versionId;
}
function clearPendingFixes(articleId: number, versionId: number | null) {
  if (fixesPending(articleId, versionId)) pendingFixes = null;
}

type Props = {
  detail: ArticleDetail;
  /** Start writing as soon as the tab opens (right after the outline was approved). */
  autoStart: boolean;
  replace: (next: ArticleDetail, notice?: string) => void;
  saved: (draft: DraftDoc, report: RuleReportDto, versionId: number) => void;
  patch: (part: Partial<ArticleDetail>) => void;
};

export function DraftEditor({ detail, autoStart, replace, saved, patch }: Props) {
  const base = `writing/articles/${detail.id}`;
  const [doc, setDoc] = useState(detail.draft);
  const [report, setReport] = useState(detail.draftReport);
  const [live, setLive] = useState<Record<number, LivePart>>({});
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [fixes, setFixes] = useState<FixProposals>({});
  const [message, setMessage] = useState("");
  const [fixMessage, setFixMessage] = useState("");
  const [manual, setManual] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [fixError, setFixError] = useState<string | null>(null);
  const stream = useStream();
  const fixStream = useStream();
  const sourceCache = useRef<ArticleSource[] | null>(null);
  const docRef = useRef<DraftDoc | null>(detail.draft);
  const reportRef = useRef<RuleReportDto | null>(detail.draftReport);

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

  /** Asks the writer for rewrites that fix rule findings; nothing is saved until the user accepts. */
  async function askFixes(body: { ruleId: string | null; quote: string | null }) {
    setFixError(null);
    setManual(0);
    if (!(await autosave.flush())) return;
    const current = docRef.current;
    if (!current) return;
    // What each part held when the AI read it: a proposal only applies to that same text.
    const before = new Map<number, string>([[INTRO, current.draft.intro], ...current.draft.sections.map((s, i) => [i, s.text] as [number, string])]);
    setFixMessage("");
    await fixStream.run(`${base}/draft/fix`, body, (name, data) => {
      const p = data as { message?: string; sectionIndex?: number; text?: string; claims?: Claims; findings?: FixProposal["findings"] };
      if (name === "status") setFixMessage(p.message ?? "");
      if (name === "proposal" && typeof p.sectionIndex === "number" && typeof p.text === "string") {
        const index = p.sectionIndex;
        const read = before.get(index);
        if (read === undefined) return;
        const item: FixProposal = { text: p.text, claims: p.claims ?? [], findings: p.findings ?? [], before: read };
        setFixes((all) => addProposal(all, index, item, textAt(index)));
      }
      if (name === "error") setFixError(p.message ?? "AI lỗi, hãy thử lại");
    });
    setFixMessage("");
    setManual(manualCount(reportRef.current, detail.skips));
  }

  // A whole-article write remounts the editor; keep asking for its fixes after that.
  const askAllFixes = useRef(() => {});
  useEffect(() => {
    askAllFixes.current = () => void askFixes({ ruleId: null, quote: null });
  });
  useEffect(() => {
    if (!fixesPending(detail.id, detail.draftVersionId)) return;
    const timer = setTimeout(() => {
      clearPendingFixes(detail.id, detail.draftVersionId);
      askAllFixes.current();
    }, 0);
    return () => clearTimeout(timer);
  }, [detail.id, detail.draftVersionId]);

  /** Runs one streamed writing job and then reloads the article from what the writer saved. */
  async function write(path: string, body: unknown) {
    setError(null);
    setProposal(null);
    fixStream.abort();
    setFixes({});
    setManual(0);
    setFixError(null);
    setFixMessage("");
    if (!(await autosave.flush())) return;
    setLive({});
    setMessage("Đang bắt đầu…");
    let final: ArticleDetail | null = null;
    let failure = "";
    let note = "";
    await stream.run(`${base}/${path}`, body, (name, data) => {
      const p = data as { message?: string; index?: number; text?: string; complete?: boolean; report?: unknown; detail?: unknown };
      const index = p.index ?? INTRO;
      if (name === "status") {
        setMessage(p.message ?? "");
        note = p.message ?? "";
      }
      if (name === "section_start") setLive((l) => ({ ...l, [index]: { text: "", state: "writing" } }));
      if (name === "delta") setLive((l) => ({ ...l, [index]: { state: "writing", text: (l[index]?.text ?? "") + (p.text ?? "") } }));
      if (name === "section_end") setLive((l) => ({ ...l, [index]: { text: l[index]?.text ?? "", state: p.complete ? "done" : "incomplete" } }));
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
    const done = final as ArticleDetail | null;
    const unchanged = note.startsWith("Không có đoạn nào") ? note : "";
    if (done) {
      if (path === "draft/generate" && needsFixes(done.draftReport, done.skips)) askFixesAfterRemount(done.id, done.draftVersionId);
      return replace(done, unchanged);
    }
    // Stopped or failed: the writer keeps what it had written, so show that.
    await reload(failure);
  }

  async function reload(failure: string) {
    try {
      const next = await callBe(ArticleDetailSchema, base);
      if (next.draftVersionId !== detail.draftVersionId) return replace(next, failure);
    } catch (cause) {
      failure ||= errorMessage(cause);
    }
    setLive({});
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

  async function loadSources() {
    sourceCache.current ??= await callBe(Sources, `${base}/sources`);
    return sourceCache.current;
  }

  async function judge() {
    if (!(await autosave.flush())) throw new Error("Chưa lưu được bài, hãy thử lại");
    const next = await callBe(RuleReportSchema, `${base}/draft/check`, jsonBody("POST", { useJudge: true }));
    setReport(next);
    patch({ draftReport: next });
  }

  async function skip(finding: FindingDto) {
    const reason = window.prompt("Vì sao bỏ qua lỗi này? (ít nhất 5 ký tự)")?.trim();
    if (!reason) return;
    if (reason.length < 5) return setError("Lý do cần ít nhất 5 ký tự");
    try {
      const next = await callBe(ArticleDetailSchema, `${base}/skips`, jsonBody("POST", { ruleId: finding.ruleId, quote: finding.quote ?? null, reason }));
      patch({ skips: next.skips });
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function unskip(finding: FindingDto) {
    const query = new URLSearchParams({ ruleId: finding.ruleId });
    if (finding.quote) query.set("quote", finding.quote);
    try {
      await callBe(anything, `${base}/skips?${query}`, { method: "DELETE" });
      const next = await callBe(ArticleDetailSchema, base);
      patch({ skips: next.skips, status: next.status, approvedVersionId: next.approvedVersionId });
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  function actions(finding: FindingDto) {
    const skipped = detail.skips.find((s) => sameSkip(finding, s));
    if (skipped)
      return (
        <>
          <span className="badge">Đã bỏ qua: {skipped.reason}</span>
          <button type="button" className="link" onClick={() => unskip(finding)}>
            Hủy bỏ qua
          </button>
        </>
      );
    return (
      <>
        {finding.quote && (
          <button type="button" className={button} disabled={stream.busy || fixStream.busy} onClick={() => askFixes({ ruleId: finding.ruleId, quote: finding.quote ?? null })}>
            AI sửa
          </button>
        )}
        {finding.level !== "H" && (
          <button type="button" className={button} disabled={stream.busy} onClick={() => skip(finding)}>
            Bỏ qua
          </button>
        )}
      </>
    );
  }

  // While the first version is being written there is no document yet: the outline gives the shape.
  const sections = doc?.draft.sections ?? detail.outline?.outline.sections.map((s) => ({ heading: s.heading, level: s.level, sourceIds: s.sourceIds ?? [], text: "" })) ?? [];
  const introSources = [...new Set(sections.flatMap((s) => s.sourceIds))];
  const writing = Object.keys(live).length > 0;
  const fixCount = Object.keys(fixes).length;

  function part(index: number) {
    const section = index === INTRO ? null : sections[index];
    return (
      <DraftSection
        key={index}
        title={section ? section.heading : "Sapo (mở bài)"}
        badge={section ? `H${section.level}` : "Sapo"}
        text={section ? section.text : (doc?.draft.intro ?? "")}
        sourceIds={section ? section.sourceIds : introSources}
        incomplete={doc?.incomplete.includes(index) ?? false}
        live={live[index]}
        busy={stream.busy || !doc}
        preview={proposal?.index === index ? proposal : null}
        fix={fixes[index] ?? null}
        acceptFix={() => acceptFix(index)}
        discardFix={() => setFixes((all) => dropProposal(all, index))}
        change={(text) => setText(index, text)}
        rewrite={() => window.confirm("Viết lại mục này? Bản hiện tại vẫn còn trong lịch sử.") && write(`draft/sections/${index}/regenerate`, {})}
        edit={(selection, action, instruction) => aiEdit(index, selection, action, instruction)}
        accept={() => {
          if (proposal) setText(index, proposal.text, proposal.claims);
          setProposal(null);
        }}
        discard={() => setProposal(null)}
        loadSources={loadSources}
        extra={
          index === INTRO && doc ? (
            <Ideas articleId={detail.id} field="sapo" before={autosave.flush} use={(o: IdeaOption) => setText(INTRO, o.text, o.claims)} />
          ) : undefined
        }
      />
    );
  }

  const head = (part: Partial<DraftDoc["draft"]>) => doc && change({ ...doc, draft: { ...doc.draft, ...part } });
  const faq = (next: DraftDoc["faq"]) => doc && change({ ...doc, faq: next });

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={doc ? button : primary}
            disabled={stream.busy}
            onClick={() => (!doc || window.confirm("Viết lại cả bài? Bản hiện tại vẫn còn trong lịch sử.")) && write("draft/generate", {})}
          >
            {stream.busy && <span className="spinner" aria-hidden="true" />}
            {doc ? "Viết lại cả bài" : "Viết bài"}
          </button>
          {doc && (
            <button type="button" className={button} disabled={stream.busy || fixStream.busy} onClick={() => askFixes({ ruleId: null, quote: null })}>
              Đề xuất sửa lỗi
            </button>
          )}
          {stream.busy && (
            <button type="button" className={button} onClick={stream.abort}>
              Dừng
            </button>
          )}
          <span role="status" className="ml-auto text-sm text-muted">
            {stream.busy ? message : fixStream.busy ? fixMessage : doc ? SAVE_LABEL[autosave.state] : ""}
          </span>
        </div>
        {fixStream.busy && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="badge badge-orange progress-busy">
              <span className="spinner" aria-hidden="true" />
              AI đang nghĩ đề xuất sửa…
            </span>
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
        {stream.busy && (
          <div className="progress">
            <div className="progress-fill progress-busy" style={{ width: "100%" }} />
          </div>
        )}
        {error && <Problem message={error} />}
        {fixError && <Problem message={fixError} />}
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {doc && !writing && (
            <section className="card flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-semibold">Tiêu đề (H1)</span>
                  <Counter text={doc.draft.title} range={LIMITS.title} />
                </span>
                <input type="text" className={`${field} text-base font-semibold`} value={doc.draft.title} onChange={(e) => head({ title: e.target.value })} />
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
          )}

          <fieldset disabled={stream.busy && !proposal} className="flex min-w-0 flex-col gap-4">
            {part(INTRO)}
            {sections.map((_, i) => part(i))}
          </fieldset>

          {doc && !writing && (
            <section className="card flex flex-col gap-3">
              <h2 className="font-semibold">Câu hỏi thường gặp (FAQ)</h2>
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
                    className={field}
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
        </div>

        <aside className="flex flex-col gap-4">
          {doc && <SeoPanel items={seoCheck(doc, doc.draft.focusKeyword)} />}
          <RulePanel report={report} judge={judge} actions={actions} />
        </aside>
      </div>
    </div>
  );
}

"use client"; // the outline tab: brief, keyword set, generate, edit, ask the AI, check, approve

import { type FindingDto, OutlineSavedSchema, RuleReportSchema, type ArticleDetail, type OutlineDoc, type RuleReportDto } from "@seo/shared";
import { ArticleDetailSchema } from "../../_utils/article-contract";
import { useCallback, useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { useStream } from "@/lib/use-stream";
import { button, field, primary, Problem, TaskLoading } from "../../../_components/ui";
import { StyleFields } from "../../_components/style-fields";
import { ModelPicker, readStoredAiModel } from "../../_components/model-picker";
import { openBlocking } from "../_utils/draft-stream";
import { addFaq, addSection, removeFaq, updateFaq } from "../_utils/outline-ops";
import { SAVE_LABEL, useAutosave } from "../_utils/use-autosave";
import { AiPrompt } from "./ai-prompt";
import { BriefCard } from "./brief-card";
import { KeywordCard } from "./keyword-card";
import { OutlineSectionCard } from "./outline-section";
import { RulePanel } from "./rule-panel";
import { SkipActions } from "./skip-actions";
import { TitleMeta } from "./title-meta";

type Props = {
  detail: ArticleDetail;
  /** The article changed as a whole (generated, approved). */
  replace: (next: ArticleDetail) => void;
  /** A field of the article changed without remounting the tab (facts saved). */
  patch: (part: Partial<ArticleDetail>) => void;
  saved: (doc: OutlineDoc, report: RuleReportDto, versionId: number) => void;
  approved: (next: ArticleDetail) => void;
};

export function OutlineEditor({ detail, replace, patch, saved, approved }: Props) {
  const base = `writing/articles/${detail.id}`;
  const [doc, setDoc] = useState(detail.outline);
  const [report, setReport] = useState(detail.outlineReport);
  const [style, setStyle] = useState(detail.style);
  const [facts, setFacts] = useState(detail.facts);
  const [target, setTarget] = useState<number | null>(null);
  const [rightTab, setRightTab] = useState<"chat" | "rules">("chat");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const stream = useStream();
  const stop = stream.abort;
  useEffect(() => stop, [stop]);
  const autoStarted = useRef(false);

  const save = useCallback(
    async (next: OutlineDoc) => {
      try {
        const got = await callBe(OutlineSavedSchema, `${base}/outline`, jsonBody("PUT", next));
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

  function change(next: OutlineDoc) {
    setDoc(next);
    autosave.schedule(next);
  }

  /** One SSE run of an outline step: status lines, then the whole article back. */
  const runOutline = useCallback(async (path: string, start: string, autoApproveAfter = false) => {
    setError(null);
    setMessage(start);
    let generated: ArticleDetail | null = null;
    const aiModel = readStoredAiModel();
    await stream.run(`${base}/${path}`, aiModel ? { aiModel } : {}, (name, data) => {
      const payload = data as { message?: string; detail?: unknown };
      if (name === "status") setMessage(payload.message ?? "");
      if (name === "error") setError(payload.message ?? "AI lỗi, hãy thử lại");
      if (name !== "done") return;
      const d = ArticleDetailSchema.safeParse(payload.detail);
      if (d.success) {
        generated = d.data;
        if (!autoApproveAfter) replace(d.data);
        return;
      }
      // A step that only saves a version still leaves the article readable.
      void callBe(ArticleDetailSchema, base)
        .then(replace)
        .catch(() => setError("Dữ liệu dàn ý từ máy chủ không hợp lệ. Hãy tải lại trang."));
    });
    if (autoApproveAfter && generated) {
      const ready: ArticleDetail = generated;
      const blockers = openBlocking(ready.outlineReport, ready.skips);
      if (blockers.length === 0) {
        setMessage("Dàn ý đã đạt — đang tự động duyệt và chuyển sang viết bài…");
        try {
          const next = await callBe(ArticleDetailSchema, `${base}/outline/approve`, { method: "POST" });
          if (typeof window !== "undefined") {
            window.sessionStorage.setItem(`pipeline-auto-export-${detail.id}`, "1");
          }
          setMessage("");
          approved(next);
          return;
        } catch (cause) {
          setError(errorMessage(cause));
          replace(ready);
        }
      } else {
        replace(ready);
        setError(`Dàn ý có ${blockers.length} lỗi chặn — hãy xử lý trước khi chuyển sang viết bài.`);
      }
    }
    setMessage("");
  }, [approved, base, replace, stream]);

  useEffect(() => {
    if (doc || autoStarted.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const mode = params.get("autostart");
    if (mode !== "outline" && mode !== "draft") return;
    const timer = setTimeout(() => {
      if (autoStarted.current) return;
      autoStarted.current = true;
      const current = new URLSearchParams(window.location.search);
      current.delete("autostart");
      const nextUrl = `${window.location.pathname}${current.toString() ? `?${current.toString()}` : ""}${window.location.hash}`;
      window.history.replaceState(null, "", nextUrl);
      void runOutline(
        "outline/generate",
        mode === "draft" ? "Đang tạo dàn ý (sẽ tự động viết bài sau khi xong)…" : "Đang tạo dàn ý…",
        mode === "draft",
      );
    }, 0);
    return () => clearTimeout(timer);
  }, [doc, runOutline]);

  async function generate() {
    if (doc) {
      const sectionCount = doc.outline.sections.length;
      const warning = `Chưa xác định được số mục đã sửa tay. Tạo lại có thể thay thế toàn bộ ${sectionCount} mục H2/H3, ba tiêu đề, meta, slug và FAQ. Dàn ý hiện tại vẫn được lưu trong lịch sử. Bạn muốn tiếp tục?`;
      if (!window.confirm(warning)) return;
    }
    setError(null);
    try {
      if (!(await autosave.flush())) return;
      await callBe(ArticleDetailSchema, `${base}/style`, jsonBody("PUT", style));
      // The Hupuna box counts even when the user did not press "Lưu thông tin".
      if (facts !== detail.facts) await callBe(ArticleDetailSchema, `${base}/facts`, jsonBody("PUT", { facts, competitorRunId: detail.competitorRunId }));
    } catch (cause) {
      setError(errorMessage(cause));
      return;
    }
    await runOutline("outline/generate", "Đang bắt đầu…");
  }

  /** "Sửa lỗi bằng AI": one pass on the current findings, saved as a new version. */
  async function fixByAi() {
    setError(null);
    try {
      if (!(await autosave.flush())) return;
    } catch (cause) {
      setError(errorMessage(cause));
      return;
    }
    await runOutline("outline/fix", "Đang sửa lỗi bằng AI…");
  }

  async function approve() {
    setApproving(true);
    setError(null);
    try {
      if (!(await autosave.flush())) return;
      approved(await callBe(ArticleDetailSchema, `${base}/outline/approve`, { method: "POST" }));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setApproving(false);
    }
  }

  async function judge() {
    if (!(await autosave.flush())) throw new Error("Chưa lưu được dàn ý, hãy thử lại");
    setReport(await callBe(RuleReportSchema, `${base}/outline/check`, jsonBody("POST", { useJudge: true })));
  }

  const [issue, setIssue] = useState<FindingDto>();
  function destinations(finding: FindingDto) {
    if (!doc) return [];
    if (finding.ruleId === "OL-03") return [{ id: "outline-meta", label: "Mô tả" }];
    if (finding.ruleId === "OL-19") return [{ id: "outline-slug", label: "Đường dẫn" }];
    if (finding.ruleId === "OL-01") {
      return doc.outline.titles.flatMap((title, i) => (finding.quote == null ? i === doc.chosenTitle : title === finding.quote)
        ? [{ id: `outline-title-${i}`, label: `Tiêu đề ${i + 1}` }] : []);
    }
    return doc.outline.sections.flatMap((section, i) => {
      const secondary = finding.ruleId === "OL-15";
      const matches = secondary
        ? section.secondary.some(k => k.normalize().toLowerCase() === finding.quote?.normalize().toLowerCase())
        : section.heading === finding.quote || finding.ruleId === "OL-23";
      return matches ? [{ id: `outline-${secondary ? "secondary" : "heading"}-${i}`, label: `${i + 1}. ${section.heading}` }] : [];
    });
  }
  function focusIssue(id: string) {
    const input = document.getElementById(id);
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return;
    const details = input.closest("details");
    if (details) details.open = true;
    input.focus({ preventScroll: true });
    input.select();
    input.scrollIntoView({ block: "center" });
  }
  function goToIssue(finding: FindingDto) {
    setIssue(finding);
    const hits = destinations(finding);
    if (hits.length === 1) focusIssue(hits[0].id);
  }
  const hits = issue ? destinations(issue) : [];
  const choices = hits.length > 1 ? (
    <div className="mt-2 grid gap-2">
      <strong>{issue?.ruleId === "OL-23" ? "Chọn mục để bổ sung" : "Chọn vị trí cần xem"}</strong>
      {hits.map(hit => <button type="button" key={hit.id} className="link text-left" onClick={() => focusIssue(hit.id)}>{hit.label}</button>)}
    </div>
  ) : !hits.length && <p role="status" className="mt-2">Không xác định được một vị trí cụ thể. Hãy xem lại yêu cầu trên và lưu dàn ý để cập nhật lỗi.</p>;

  const blockingCount = openBlocking(report, detail.skips).length;
  const blocked = blockingCount > 0;
  const totalFindings = report?.findings.length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={doc ? button : primary} disabled={stream.busy} onClick={generate}>
            {stream.busy && <span className="spinner" aria-hidden="true" />}
            {stream.busy ? message || "AI đang xử lý…" : doc ? "Tạo lại dàn ý" : "Tạo dàn ý"}
          </button>
          {doc && (
            <button type="button" className={primary} disabled={stream.busy || approving || blocked} onClick={approve}>
              Duyệt dàn ý và viết bài
            </button>
          )}
          {doc && blocked && (
            <button type="button" className={button} disabled={stream.busy} onClick={fixByAi}>
              Sửa lỗi bằng AI
            </button>
          )}
          {stream.busy && (
            <button type="button" className={button} onClick={stream.abort}>
              Dừng
            </button>
          )}
          <ModelPicker mine kind="planning" compact disabled={stream.busy} />
          {!stream.busy && <span role="status" className="ml-auto text-sm text-muted">
            {doc ? SAVE_LABEL[autosave.state] : ""}
              {autosave.state === "failed" && (
                <button type="button" className="btn" onClick={() => void autosave.flush()}>Thử lưu lại</button>
              )}
          </span>}
        </div>
        {stream.busy && (
          <TaskLoading label={message || "Đang tạo dàn ý…"} />
        )}
        {blocked && <p className="hint">Dàn ý còn lỗi mức chặn. Sửa hoặc cho qua các lỗi đó rồi mới duyệt được.</p>}
        {error && <Problem message={error} />}
        <details open={!doc && !stream.busy}>
          <summary className="cursor-pointer text-sm font-semibold">Giọng văn và khung bài (áp dụng khi tạo dàn ý)</summary>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <StyleFields value={style} onChange={setStyle} />
          </div>
        </details>
      </section>

      <fieldset disabled={stream.busy} className="flex flex-col gap-4">
        {doc && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_440px] lg:items-start">
            {/* CỘT TRÁI: Title SEO, H1, Meta, Slug + Cấu trúc H2/H3 + FAQ + Tham khảo */}
            <div className="flex min-w-0 flex-col gap-4">
              <TitleMeta articleId={detail.id} doc={doc} change={change} before={autosave.flush} />

              <section className="card flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold">Cấu trúc bài viết ({doc.outline.sections.length} mục H2/H3)</h2>
                  <button type="button" className={button} onClick={() => change(addSection(doc, doc.outline.sections.length - 1, 2))}>
                    + Thêm mục cuối
                  </button>
                </div>
                <div className="flex flex-col gap-2">
                  {doc.outline.sections.map((section, i) => (
                    <OutlineSectionCard
                      key={i}
                      doc={doc}
                      index={i}
                      findings={(report?.findings ?? []).filter((f) => f.quote === section.heading)}
                      change={change}
                      prompt={<AiPrompt articleId={detail.id} doc={doc} target={i} before={autosave.flush} accept={change} />}
                    />
                  ))}
                </div>
              </section>

              <section className="card flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-semibold">Câu hỏi thường gặp ({doc.outline.faq.length})</h2>
                  <button type="button" className={button} onClick={() => change(addFaq(doc))}>
                    + Thêm câu hỏi
                  </button>
                </div>
                {doc.outline.faq.map((q, i) => (
                  <div key={i} className="flex gap-2">
                    <input type="text" aria-label={`Câu hỏi ${i + 1}`} className={`${field} flex-1`} value={q} onChange={(e) => change(updateFaq(doc, i, e.target.value))} />
                    <button type="button" className={button} onClick={() => change(removeFaq(doc, i))}>
                      Xóa
                    </button>
                  </div>
                ))}
              </section>

              <details className="card">
                <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-text">
                  Thông tin tham khảo (Bộ từ khóa &amp; Dữ kiện Hupuna)
                </summary>
                <div className="mt-3 flex flex-col gap-4">
                  <KeywordCard doc={doc} change={change} />
                  <BriefCard detail={detail} doc={doc} patch={patch} facts={facts} setFacts={setFacts} />
                </div>
              </details>
            </div>

            {/* CỘT PHẢI STICKY: Mở sẵn Trợ lý Chat AI song song ngay từ đầu trang + Tab Kiểm tra lỗi */}
            <aside className="flex flex-col gap-3 lg:sticky lg:top-16">
              <div
                role="tablist"
                aria-label="Trợ lý và kiểm tra dàn ý"
                className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-surface p-1 shadow-xs"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "chat"}
                  onClick={() => setRightTab("chat")}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    rightTab === "chat"
                      ? "bg-accent text-white shadow-xs"
                      : "text-muted hover:bg-slate-100 hover:text-text"
                  }`}
                >
                  Trợ lý AI dàn ý
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "rules"}
                  onClick={() => setRightTab("rules")}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    rightTab === "rules"
                      ? "bg-accent text-white shadow-xs"
                      : "text-muted hover:bg-slate-100 hover:text-text"
                  }`}
                >
                  <span>Kiểm tra lỗi</span>
                  {totalFindings > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                        rightTab === "rules"
                          ? "bg-white/20 text-white"
                          : blockingCount > 0
                            ? "bg-rose-100 text-rose-700"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {blockingCount > 0 ? `${blockingCount} chặn` : totalFindings}
                    </span>
                  )}
                </button>
              </div>

              <div className={rightTab === "chat" ? "block" : "hidden"}>
                <AiPrompt
                  articleId={detail.id}
                  doc={doc}
                  target={target}
                  setTarget={setTarget}
                  before={autosave.flush}
                  accept={change}
                />
              </div>

              {rightTab === "rules" && (
                <RulePanel autoFixed={detail.outline?.autoFixed} report={report} judge={judge} skips={detail.skips} navigate={goToIssue} active={issue} choices={choices} actions={(finding) => <SkipActions detail={detail} finding={finding} patch={patch} fail={setError} />} />
              )}
            </aside>
          </div>
        )}
      </fieldset>
    </div>
  );
}

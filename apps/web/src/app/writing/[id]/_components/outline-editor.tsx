"use client"; // the outline tab: brief, keyword set, generate, edit, ask the AI, check, approve

import { ArticleDetailSchema, OutlineSavedSchema, ProductNameSchema, RuleReportSchema, type ArticleDetail, type OutlineDoc, type RuleReportDto } from "@seo/shared";
import { useCallback, useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { useStream } from "@/lib/use-stream";
import { button, field, primary, Problem } from "../../../_components/ui";
import { StyleFields } from "../../_components/style-fields";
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

const Products = ProductNameSchema.array();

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
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const stream = useStream();
  const stop = stream.abort;
  useEffect(() => stop, [stop]);

  const products = useLoad(Products, `catalog/products?groupId=${detail.groupId}`);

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
  async function runOutline(path: string, start: string) {
    setError(null);
    setMessage(start);
    await stream.run(`${base}/${path}`, {}, (name, data) => {
      const payload = data as { message?: string; detail?: unknown };
      if (name === "status") setMessage(payload.message ?? "");
      if (name === "error") setError(payload.message ?? "AI lỗi, hãy thử lại");
      if (name !== "done") return;
      const d = ArticleDetailSchema.safeParse(payload.detail);
      if (d.success) {
        replace(d.data);
        return;
      }
      // A step that only saves a version still leaves the article readable.
      void callBe(ArticleDetailSchema, base)
        .then(replace)
        .catch(() => setError("Dữ liệu dàn ý từ máy chủ không hợp lệ. Hãy tải lại trang."));
    });
    setMessage("");
  }

  async function generate() {
    if (doc && !window.confirm("Tạo lại dàn ý? Dàn ý hiện tại vẫn còn trong lịch sử phiên bản.")) return;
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

  function rewrite(index: number) {
    setTarget(index);
    document.getElementById("ai-prompt")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const blocked = openBlocking(report, detail.skips).length > 0;

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={doc ? button : primary} disabled={stream.busy} onClick={generate}>
            {stream.busy && <span className="spinner" aria-hidden="true" />}
            {doc ? "Tạo lại dàn ý" : "Tạo dàn ý"}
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
          <span role="status" className="ml-auto text-sm text-muted">
            {stream.busy ? message : doc ? SAVE_LABEL[autosave.state] : ""}
          </span>
        </div>
        {stream.busy && (
          <div className="progress">
            <div className="progress-fill progress-busy" style={{ width: "100%" }} />
          </div>
        )}
        {blocked && <p className="hint">Dàn ý còn lỗi mức chặn. Sửa hoặc cho qua các lỗi đó rồi mới duyệt được.</p>}
        {error && <Problem message={error} />}
        <details open={!doc}>
          <summary className="cursor-pointer text-sm font-semibold">Giọng văn và khung bài (áp dụng khi tạo dàn ý)</summary>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <StyleFields value={style} onChange={setStyle} />
          </div>
        </details>
      </section>

      <fieldset disabled={stream.busy} className="flex flex-col gap-4">
        <BriefCard detail={detail} doc={doc} products={products.data ?? []} patch={patch} facts={facts} setFacts={setFacts} />
        {doc && (
          <>
            <KeywordCard doc={doc} change={change} />

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
              <div className="flex min-w-0 flex-col gap-4">
                <TitleMeta articleId={detail.id} doc={doc} change={change} before={autosave.flush} />
                {doc.outline.sections.map((section, i) => (
                  <OutlineSectionCard
                    key={i}
                    doc={doc}
                    index={i}
                    findings={(report?.findings ?? []).filter((f) => f.quote === section.heading)}
                    change={change}
                    rewrite={rewrite}
                  />
                ))}
                <button type="button" className={`${button} self-start`} onClick={() => change(addSection(doc, doc.outline.sections.length - 1, 2))}>
                  Thêm mục cuối
                </button>
                {products.error && <Problem message={products.error} retry={products.reload} />}

                <section className="card flex flex-col gap-2">
                  <h2 className="font-semibold">Câu hỏi thường gặp (FAQ)</h2>
                  {doc.outline.faq.map((q, i) => (
                    <div key={i} className="flex gap-2">
                      <input type="text" aria-label={`Câu hỏi ${i + 1}`} className={`${field} flex-1`} value={q} onChange={(e) => change(updateFaq(doc, i, e.target.value))} />
                      <button type="button" className={button} onClick={() => change(removeFaq(doc, i))}>
                        Xóa
                      </button>
                    </div>
                  ))}
                  <button type="button" className={`${button} self-start`} onClick={() => change(addFaq(doc))}>
                    Thêm câu hỏi
                  </button>
                </section>
              </div>

              <aside className="flex flex-col gap-4">
                <AiPrompt articleId={detail.id} doc={doc} target={target} setTarget={setTarget} before={autosave.flush} accept={change} />
                <RulePanel report={report} judge={judge} actions={(finding) => <SkipActions detail={detail} finding={finding} patch={patch} fail={setError} />} />
              </aside>
            </div>
          </>
        )}
      </fieldset>
    </div>
  );
}

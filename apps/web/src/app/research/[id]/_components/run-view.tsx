"use client"; // polls one run and lets the user review and edit it

import { effective, ProductGroupSchema, RunDetailSchema, VolumeFetchSchema, VolumeResultSchema, type RunDetailDto } from "@seo/shared";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, jsonBody, useLoad } from "@/lib/use-load";
import { button, primary, Problem } from "../../../_components/ui";
import { BUSY, RUN_STATUS } from "../../_components/labels";
import { downloadCsv } from "../_utils/export-csv";
import { clusterRows } from "../_utils/clusters";
import { STEPS, stepStates, type StepState } from "../_utils/view";
import { BudgetGate } from "./budget-gate";
import { ClusterList } from "./cluster-list";
import { KeywordTable } from "./keyword-table";

const Groups = ProductGroupSchema.array();
type Tab = "clusters" | "keywords" | "notes";
const isBusy = (d: RunDetailDto) => BUSY.includes(d.run.status);

export type Send = (path: string, method: string, body?: unknown) => Promise<void>;
export type SendMany = (edits: { path: string; body: unknown }[]) => Promise<void>;

function VolumeUpload({ runId, done }: { runId: number; done: () => void }) {
  const [message, setMessage] = useState("");

  async function upload(file: File) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const base64 = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
      const { matched } = await callBe(VolumeResultSchema, `research/runs/${runId}/volume`, jsonBody("POST", { file: base64 }));
      setMessage(`Đã gắn lượt tìm cho ${matched} từ`);
      done();
    } catch (cause) {
      setMessage(errorMessage(cause));
    }
  }

  return (
    <>
      <label className={`${button} focus-within:outline-2`} title="File CSV xuất từ Google Keyword Planner, dưới 2 MB">
        Nhập file
        <input type="file" accept=".csv" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </label>
      {message && <span role="status" className="text-sm">{message}</span>}
    </>
  );
}

function VolumeFetch({ runId, missing, done }: { runId: number; missing: number; done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function fetchVolume() {
    if (!window.confirm(`Lấy lượt tìm cho tối đa ${missing} từ qua DataForSEO, phí khoảng $0,09. Tiếp tục?`)) return;
    setBusy(true);
    setMessage("");
    try {
      const r = await callBe(VolumeFetchSchema, `research/runs/${runId}/volume/fetch`, jsonBody("POST", {}));
      setMessage(`Gắn được ${r.matched} từ · phí $${r.cost}${r.skipped ? ` · bỏ qua ${r.skipped} từ không hợp lệ` : ""}`);
      done();
    } catch (cause) {
      setMessage(errorMessage(cause));
    }
    setBusy(false);
  }

  return (
    <>
      <button type="button" className={button} disabled={busy || missing === 0} onClick={fetchVolume}>
        {busy ? "Đang lấy..." : "Lấy lượt tìm"}
      </button>
      {message && <span role="status" className="text-sm">{message}</span>}
    </>
  );
}

export function RunView({ runId }: { runId: number }) {
  const [version, setVersion] = useState(0);
  const detail = useLoad(RunDetailSchema, `research/runs/${runId}?v=${version}`, isBusy);
  const groups = useLoad(Groups, "catalog/groups");
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);

  const send: Send = async (path, method, body) => {
    setProblem(null);
    try {
      await callBe(anything, path, jsonBody(method, body ?? {}));
    } catch (cause) {
      setProblem(errorMessage(cause));
    }
    setVersion((v) => v + 1);
  };

  /** Several edits one after another, with a single reload at the end. */
  const sendMany: SendMany = async (edits) => {
    setProblem(null);
    try {
      for (const e of edits) await callBe(anything, e.path, jsonBody("PATCH", e.body));
    } catch (cause) {
      setProblem(errorMessage(cause));
    }
    setVersion((v) => v + 1);
  };

  async function rerun(step: "filter" | "cluster") {
    const path = `research/runs/${runId}/rerun`;
    try {
      await callBe(anything, path, jsonBody("POST", { step, confirm: false }));
      setVersion((v) => v + 1);
    } catch (cause) {
      const message = errorMessage(cause);
      // The BE refuses when user edits would be lost and says how many.
      if (message.startsWith("Chạy lại sẽ mất")) {
        if (window.confirm(`${message}. Vẫn chạy lại?`)) await send(path, "POST", { step, confirm: true });
      } else setProblem(message);
    }
  }

  const d = detail.data;
  if (!d) return detail.error ? <Problem message={detail.error} retry={detail.reload} /> : <p>Đang tải...</p>;
  const waiting = d.keywords.some((k) => effective(k.status) === "keep" && k.serpState !== "done");
  const searched = d.keywords.some((k) => k.serpState === "done");

  // Until the user picks one, show clusters when there are some, else the keywords to review.
  const shown: Tab = tab ?? (d.clusters.length > 0 ? "clusters" : "keywords");
  const tabs: [Tab, string][] = [
    ["clusters", `Cụm (${clusterRows(d).length})`],
    ["keywords", `Từ khóa (${d.keywords.length})`],
    ["notes", `Ghi chú (${d.run.notes.length})`],
  ];

  return (
    <>
      <section className="card flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <p className="text-base font-semibold break-words">{d.run.seeds.join(", ")}</p>
            <p role="status" className="text-sm text-muted">{RUN_STATUS[d.run.status]}</p>
          </div>
          {!isBusy(d) && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={primary} onClick={() => downloadCsv(d)}>
                Tải CSV
              </button>
              <VolumeFetch runId={runId} missing={d.keywords.filter((k) => effective(k.status) !== "drop" && k.volume === null).length} done={() => setVersion((v) => v + 1)} />
              <VolumeUpload runId={runId} done={() => setVersion((v) => v + 1)} />
              <details className="menu">
                <summary className={button}>Chạy lại ▾</summary>
                <div onClick={(e) => e.currentTarget.parentElement?.removeAttribute("open")}>
                  <MenuItem title="Lọc lại" hint="AI chấm lại giữ / loại" onClick={() => rerun("filter")} />
                  {searched && <MenuItem title="Phân cụm lại" hint="Không tốn điểm" onClick={() => rerun("cluster")} />}
                  {(d.run.status === "done" || d.run.status === "failed") && waiting && (
                    <MenuItem title="Tra tiếp từ còn chờ" hint="Duyệt số lượt trước" onClick={() => send(`research/runs/${runId}/reopen`, "POST")} />
                  )}
                </div>
              </details>
            </div>
          )}
        </div>
        <ol className="steps">
          {stepStates(d.run.status, searched).map((state, i) => (
            <li key={STEPS[i]} data-state={state} aria-current={state === "active" ? "step" : undefined}>
              <span>{state === "done" ? "✓" : i + 1}</span>
              {STEPS[i]}
            </li>
          ))}
        </ol>
        <p className="hint">{nextStep(d)}</p>
        <Progress states={stepStates(d.run.status, searched)} busy={isBusy(d)} />
        {d.run.error && <Problem message={d.run.error} />}
        {detail.error && <Problem message={detail.error} />}
        {problem && <Problem message={problem} />}
      </section>
      {d.run.status === "awaiting_budget" && <BudgetGate key={version} runId={runId} send={send} />}
      <section className="card flex flex-col gap-4">
        <div className="tabs">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={shown === id} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        {shown === "clusters" && <ClusterList detail={d} send={send} sendMany={sendMany} />}
        {shown === "keywords" && <KeywordTable detail={d} groups={groups.data ?? []} send={send} sendMany={sendMany} />}
        {shown === "notes" &&
          (d.run.notes.length === 0 ? (
            <p className="text-sm text-muted">Lượt chạy này không có ghi chú.</p>
          ) : (
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              {d.run.notes.map((n, i) => (
                <li key={i}>{n.replace(/^[A-Z]{1,3}-\d+:\s*/, "")}</li>
              ))}
            </ul>
          ))}
      </section>
    </>
  );
}

/** Thin bar under the steps; it breathes while a step is running. */
function Progress({ states, busy }: { states: StepState[]; busy: boolean }) {
  const done = states.filter((s) => s === "done").length + (states.includes("active") ? 0.5 : 0);
  const percent = Math.round((done / states.length) * 100);
  return (
    <div className="progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Tiến độ lượt chạy">
      <div className={busy ? "progress-fill progress-busy" : "progress-fill"} style={{ width: `${percent}%` }} />
    </div>
  );
}

/** One plain sentence on what the user should do now. */
function nextStep(d: RunDetailDto): string {
  const review = d.keywords.filter((k) => effective(k.status) === "review").length;
  const extra = review > 0 ? ` Có ${review} từ "Cần xem" ở tab Từ khóa, xem hay không tùy bạn.` : "";
  if (isBusy(d)) return "Tool đang chạy, trang tự cập nhật. Bạn có thể đóng trang rồi quay lại sau.";
  if (d.run.status === "awaiting_budget") return "Bước tiếp: chọn số lượt tra Google bên dưới rồi bấm \"Tra và phân cụm\"." + extra;
  if (d.run.status === "failed") return "Lượt chạy bị lỗi. Đọc lỗi bên dưới rồi thử \"Chạy lại\".";
  if (d.clusters.length === 0) return "Chưa có cụm nào. Giữ thêm từ ở tab Từ khóa rồi chọn \"Chạy lại → Tra tiếp từ còn chờ\".";
  return "Xong. Xem các cụm \"Nên làm\", gộp hoặc chuyển từ cho đúng ý, rồi bấm \"Tải CSV\"." + extra;
}

function MenuItem({ title, hint, onClick }: { title: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}>
      <span className="font-medium">{title}</span>
      <span className="text-muted">{hint}</span>
    </button>
  );
}

"use client"; // polls one run and lets the user review and edit it

import { effective, ProductGroupSchema, RunDetailSchema, VolumeFetchSchema, VolumeResultSchema, type RunDetailDto } from "@seo/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, jsonBody, useLoad } from "@/lib/use-load";
import { button, Problem } from "../../../_components/ui";
import { BUSY, RUN_STATUS } from "../../_components/labels";
import { downloadCsv } from "../_utils/export-csv";
import { clusterRows } from "../_utils/clusters";
import { STEPS, stepStates } from "../_utils/view";
import { keywordId, withPending, type PendingEdits } from "../_utils/pending";
import { lostOnRecluster, keyToView, viewToKey, type View } from "../_utils/workspace";
import { BudgetGate } from "./budget-gate";
import { Workspace } from "./workspace";

const Groups = ProductGroupSchema.array();
const isBusy = (d: RunDetailDto) => BUSY.includes(d.run.status);

export type Send = (path: string, method: string, body?: unknown) => Promise<void>;
export type SendMany = (edits: { path: string; body: unknown }[]) => Promise<void>;

function VolumeUpload({ runId, done }: { runId: number; done: () => void }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    setFailed(false);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const base64 = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
      const { matched } = await callBe(VolumeResultSchema, `research/runs/${runId}/volume`, jsonBody("POST", { file: base64 }));
      setMessage(`Đã gắn lượt tìm cho ${matched} từ`);
      done();
    } catch (cause) {
      setMessage(errorMessage(cause));
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <label className={`${button} focus-within:outline-2`} title="File CSV xuất từ Google Keyword Planner, dưới 2 MB">
        {busy ? "Đang nhập..." : "Nhập file"}
        <input type="file" accept=".csv" className="sr-only" disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </label>
      {message && <span role={failed ? "alert" : "status"} className={failed ? "text-sm text-danger" : "text-sm"}>{message}</span>}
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
      setMessage(`Gắn được ${r.matched} từ · phí $${r.cost.toLocaleString("vi-VN")}${r.skipped ? ` · bỏ qua ${r.skipped} từ không hợp lệ` : ""}`);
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
  /** Status changes shown before the save and the reload finish. */
  const [pending, setPending] = useState<PendingEdits>({});
  const [seen, setSeen] = useState(detail.data);
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<View | null>(() => {
    if (typeof window === "undefined") return null;
    const raw = new URLSearchParams(window.location.search).get("view");
    return raw ? keyToView(raw) : null;
  });
  const show = (v: View) => {
    setView(v);
    window.history.replaceState(null, "", `?view=${encodeURIComponent(viewToKey(v))}`);
  };
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 2500);
    return () => clearTimeout(t);
  }, [notice]);

  /** Shows the edits at once; they go when the next reload brings the saved run. */
  const showNow = (edits: { path: string; body: unknown }[]) =>
    setPending((all) => {
      const next = { ...all };
      for (const e of edits) {
        const id = keywordId(e.path);
        if (id !== null) next[id] = e.body as PendingEdits[number];
      }
      return next;
    });

  const send: Send = async (path, method, body) => {
    setSending(true);
    setProblem(null);
    if (method === "PATCH") showNow([{ path, body }]);
    try {
      await callBe(anything, path, jsonBody(method, body ?? {}));
      setNotice("Đã lưu thay đổi");
    } catch (cause) {
      setProblem(errorMessage(cause));
      setPending({});
    } finally {
      setSending(false);
    }
    setVersion((v) => v + 1);
  };

  /** Several edits one after another, with a single reload at the end. */
  const sendMany: SendMany = async (edits) => {
    setSending(true);
    setProblem(null);
    try {
      showNow(edits);
      const ids = edits.map((e) => keywordId(e.path));
      // Keyword edits go in one request; anything else one by one as before.
      if (ids.every((id) => id !== null))
        await callBe(anything, "research/keywords", jsonBody("PATCH", { edits: edits.map((e, i) => ({ ...(e.body as object), id: ids[i] })) }));
      else for (const e of edits) await callBe(anything, e.path, jsonBody("PATCH", e.body));
      setNotice("Đã lưu thay đổi");
    } catch (cause) {
      setProblem(errorMessage(cause));
      setPending({});
    } finally {
      setSending(false);
    }
    setVersion((v) => v + 1);
  };

  async function rerun(step: "filter" | "cluster") {
    if (sending) return;
    const path = `research/runs/${runId}/rerun`;
    setSending(true);
    try {
      await callBe(anything, path, jsonBody("POST", { step, confirm: false }));
      setVersion((v) => v + 1);
    } catch (cause) {
      const message = errorMessage(cause);
      // The BE refuses when user edits would be lost and says how many.
      if (message.startsWith("Chạy lại sẽ mất")) {
        if (window.confirm(`${message}. Vẫn chạy lại?`)) await send(path, "POST", { step, confirm: true });
      } else setProblem(message);
    } finally {
      setSending(false);
    }
  }

  async function reopen(lost: number) {
    if (lost > 0 && !window.confirm(`Phân cụm lại sau khi kiểm chứng sẽ mất ${lost} mục bạn đã sửa. Vẫn kiểm chứng thêm?`)) return;
    await send(`research/runs/${runId}/reopen`, "POST");
  }

  // A run read after the save already holds the edits; while one is still saving they stay shown.
  if (detail.data !== seen) {
    setSeen(detail.data);
    if (!sending && Object.keys(pending).length > 0) setPending({});
  }
  const d = detail.data && withPending(detail.data, pending);
  if (!d) return detail.error ? <Problem message={detail.error} retry={detail.reload} /> : (
    <div role="status" aria-label="Đang tải" className="flex flex-col gap-2">
      <div className="skeleton h-4 w-48" />
      <div className="skeleton h-4 w-72" />
      <div className="skeleton h-4 w-60" />
    </div>
  );
  const waiting = d.keywords.some((k) => effective(k.status) === "keep" && k.serpState !== "done");
  const searched = d.keywords.some((k) => k.serpState === "done");
  const review = d.keywords.filter((k) => effective(k.status) === "review").length;
  const first = clusterRows(d)[0];
  // Until the user picks one, open the most promising cluster when there is one.
  const shown: View = view ?? first?.cluster.id ?? "all";

  return (
    <>
      <section className="card flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Link href="/research" className="link self-start">← Danh sách lượt nghiên cứu</Link>
            <p className="text-base font-semibold break-words">{d.run.seeds.join(", ")}</p>
            <p role="status" className="text-sm text-muted">
              {RUN_STATUS[d.run.status]} · {d.keywords.length} từ · {d.clusters.length} cụm
            </p>
            {d.run.newProduct && <span className="badge badge-blue self-start">Phát triển sản phẩm mới</span>}
          </div>
          {!isBusy(d) && (
            <details className="menu">
              <summary className={button}>Thao tác khác ▾</summary>
              <div>
                <MenuItem title="Tải CSV" hint="Toàn bộ cụm và từ khóa" onClick={() => downloadCsv(d)} />
                <MenuItem title="Lọc lại" hint="AI chấm lại giữ / loại" onClick={() => rerun("filter")} disabled={sending} />
                {searched && <MenuItem title="Phân cụm lại" hint="Không tốn điểm" onClick={() => rerun("cluster")} disabled={sending} />}
                {(d.run.status === "done" || d.run.status === "failed") && waiting && (
                  <MenuItem title="Kiểm chứng thêm" hint="Tra Google các từ còn chờ" onClick={() => reopen(lostOnRecluster(d))} />
                )}
                <VolumeFetch runId={runId} missing={d.keywords.filter((k) => effective(k.status) !== "drop" && k.volume === null).length} done={() => setVersion((v) => v + 1)} />
                <VolumeUpload runId={runId} done={() => setVersion((v) => v + 1)} />
              </div>
            </details>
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
        {sending && !isBusy(d) && (
          <p role="status" className="text-sm text-muted">
            <span className="spinner" aria-hidden="true" />
            Đang gửi yêu cầu…
          </p>
        )}
        {isBusy(d) && <Progress percent={d.run.progress} label={d.run.progressLabel ?? RUN_STATUS[d.run.status]} />}
        {nextStep(d) && <p className="hint">{nextStep(d)}</p>}
        {review > 0 && !isBusy(d) && shown !== "review" && (
          <p className="flex flex-wrap items-center gap-3 text-sm">
            <span className="badge badge-orange">{review} từ cần bạn xem</span>
            <button type="button" className="link" onClick={() => show("review")}>
              Xem ngay
            </button>
          </p>
        )}
        {d.run.error && <Problem message={d.run.error} />}
        {detail.error && <Problem message={detail.error} />}
        {problem && <Problem message={problem} />}
        {notice && <p role="status" className="text-sm text-muted">{notice}</p>}
      </section>
      {d.run.status === "awaiting_budget" && <BudgetGate key={version} runId={runId} send={send} />}
      <Workspace detail={d} groups={groups.data ?? []} view={shown} show={show} send={send} sendMany={sendMany} sending={sending} reload={() => setVersion((v) => v + 1)} />
    </>
  );
}

function Progress({ percent, label }: { percent: number; label: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="flex justify-between gap-3 text-sm">
        <span>
          <span className="spinner" aria-hidden="true" />
          {label}
        </span>
        <span className="font-semibold tabular-nums">{percent}%</span>
      </p>
      <div className="progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="progress-fill progress-busy" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/** Only says the clusters shown are provisional while a re-check runs. */
function nextStep(d: RunDetailDto): string {
  return isBusy(d) && d.clusters.length ? "Đang kiểm chứng. Cụm bên dưới là bản dự kiến." : "";
}

function MenuItem({ title, hint, onClick, disabled }: { title: string; hint: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.currentTarget.closest("details")?.removeAttribute("open");
        onClick();
      }}
    >
      <span className="font-medium">{title}</span>
      <span className="text-muted">{hint}</span>
    </button>
  );
}

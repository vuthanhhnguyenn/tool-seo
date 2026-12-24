"use client"; // polls one run and lets the user review and edit it

import { effective, ProductGroupSchema, RunDetailSchema, VolumeResultSchema, type RunDetailDto } from "@seo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, jsonBody, useList, useLoad } from "@/lib/use-load";
import { ModelPicker } from "../../../writing/_components/model-picker";
import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";
import { button, Problem, Spinner } from "../../../_components/ui";
import { BUSY } from "../../_components/labels";
import { ResearchProgress } from "../../_components/research-progress";
import { downloadCsv } from "../_utils/export-csv";
import { clusterRows } from "../_utils/clusters";
import { STEPS, stepStates } from "../_utils/view";
import { keywordId, withPending, type PendingEdits } from "../_utils/pending";
import { keyToView, looseWords, viewToKey, type View } from "../_utils/workspace";
import { ResearchOverviewPanel } from "./research-overview-panel";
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
        {busy && <Spinner />}
        {busy ? "Đang nhập..." : "Nhập lượt tìm (Keyword Planner)"}
        <input type="file" accept=".csv" className="sr-only" disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </label>
      {message && <span role={failed ? "alert" : "status"} className={failed ? "text-sm text-danger" : "text-sm"}>{message}</span>}
    </>
  );
}

export function RunView({ runId }: { runId: number }) {
  const router = useRouter();
  const [version, setVersion] = useState(0);
  const detail = useLoad(RunDetailSchema, `research/runs/${runId}?v=${version}`, isBusy);
  const groups = useList(Groups, "catalog/groups");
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

  // A run read after the save already holds the edits; while one is still saving they stay shown.
  if (detail.data !== seen) {
    setSeen(detail.data);
    if (!sending && Object.keys(pending).length > 0) setPending({});
  }
  const d = detail.data && withPending(detail.data, pending);
  if (!d) {
    // The way back stays in every state, so a failed or slow load never strands the user.
    return (
      <section className="card flex flex-col gap-3">
        <Link href="/research" className="link self-start">Danh sách lượt nghiên cứu</Link>
        {detail.error ? (
          <Problem message={detail.error} retry={detail.reload} />
        ) : (
          <div role="status" aria-label="Đang tải" className="flex flex-col gap-2">
            <div className="skeleton h-5 w-56" />
            <div className="skeleton h-4 w-72" />
            <div className="skeleton h-4 w-60" />
          </div>
        )}
      </section>
    );
  }
  const review = d.keywords.filter((k) => effective(k.status) === "review").length;
  const loose = looseWords(d.keywords);
  const first = clusterRows(d)[0];
  // Until the user picks one, open the most promising cluster when there is one.
  const shown: View = view ?? first?.cluster.id ?? "all";

  return (
    <>
      <section className="card flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <Link href="/research" className="link self-start text-xs">Danh sách lượt nghiên cứu</Link>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h1 className="text-lg font-semibold break-words">{d.run.seeds.join(", ")}</h1>
              <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted">
                <StatusBadge {...statusInfo("run", d.run.status)} />
                <span>· {d.keywords.length} từ · {d.clusters.length} cụm</span>
              </span>
              {d.run.newProduct && <span className="badge badge-blue">Phát triển sản phẩm mới</span>}
            </div>
          </div>
          {!isBusy(d) && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <ModelPicker flow="research" compact disabled={sending} />
              <VolumeUpload runId={runId} done={() => setVersion((v) => v + 1)} />
              <details className="menu">
              <summary className={button}>Thao tác khác ▾</summary>
              <div>
                <MenuItem title="Phân tích bằng Trợ lý riêng" hint="Claude chọn bài nên viết trước, cần mật khẩu riêng" onClick={() => router.push(`/my-assistant?source=keywords:${runId}`)} />
                <MenuItem title="Tải CSV" hint="Toàn bộ cụm và từ khóa" onClick={() => downloadCsv(d)} />
                <MenuItem title="Lọc lại" hint="AI chấm lại giữ / loại" onClick={() => rerun("filter")} disabled={sending} />
                <MenuItem title="Phân cụm lại" hint="AI gom lại từ đầu" onClick={() => rerun("cluster")} disabled={sending} />
              </div>
            </details>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2">
          <ol className="steps">
            {stepStates(d.run.status).map((state, i) => (
              <li key={STEPS[i]} data-state={state} aria-current={state === "active" ? "step" : undefined}>
                <span>{state === "done" ? "✓" : i + 1}</span>
                {STEPS[i]}
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {review > 0 && !isBusy(d) && shown !== "review" && (
              <span className="inline-flex items-center gap-2">
                <StatusBadge tone="wait" label={`${review} từ cần bạn xem`} />
                <button type="button" className="link" onClick={() => show("review")}>
                  Xem ngay
                </button>
              </span>
            )}
            {loose > 0 && d.run.status === "done" && (
              <span className="inline-flex items-center gap-2">
                <StatusBadge tone="wait" label={`${loose} từ chưa có cụm`} />
                <button type="button" className={`${button} h-7 px-2.5 text-xs`} disabled={sending} onClick={() => send(`research/runs/${runId}/assign`, "POST")}>
                  Xếp {loose} từ chưa có cụm
                </button>
              </span>
            )}
          </div>
        </div>

        {sending && !isBusy(d) && (
          <p role="status" className="text-xs text-muted">
            <span className="spinner" aria-hidden="true" />
            Đang gửi yêu cầu…
          </p>
        )}
        {isBusy(d) && <ResearchProgress detail={d} />}
        {nextStep(d) && <p className="hint">{nextStep(d)}</p>}
        {d.run.status === "failed" && (
          <Problem
            message={d.run.error ?? "Lượt chạy bị lỗi"}
            retry={sending ? undefined : () => void send(`research/runs/${runId}/resume`, "POST")}
            retryLabel="Chạy tiếp"
          />
        )}
        {d.run.status !== "failed" && d.run.error && <Problem message={d.run.error} />}
        {detail.error && <Problem message={detail.error} />}
        {problem && <Problem message={problem} />}
        {notice && <p role="status" className="text-xs text-muted">{notice}</p>}
      </section>
      {d.run.status === "awaiting_budget" && (
        <section className="card flex flex-wrap items-center gap-3">
          <p className="flex-1 text-sm">Lượt này được tạo trước khi bỏ bước tra Google. Gom cụm bằng AI để hoàn tất.</p>
          <button type="button" className={button} disabled={sending} onClick={() => rerun("cluster")}>
            Gom cụm bằng AI
          </button>
        </section>
      )}
      {d.keywords.length > 0 && (
        <details className="card">
          <summary className="cursor-pointer text-sm font-semibold">Tổng quan chi tiết</summary>
          <div className="mt-3">
            <ResearchOverviewPanel
              detail={d}
              view={shown}
              onShow={show}
              onDownloadCsv={() => downloadCsv(d)}
            />
          </div>
        </details>
      )}
      <Workspace detail={d} groups={groups.data ?? []} view={shown} show={show} send={send} sendMany={sendMany} sending={sending} reload={() => setVersion((v) => v + 1)} />
    </>
  );
}

/** Only says the clusters shown are provisional while a re-check runs. */
function nextStep(d: RunDetailDto): string {
  return isBusy(d) && d.clusters.length ? "Đang chạy. Cụm bên dưới là bản dự kiến." : "";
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

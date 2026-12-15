"use client";

import { effective, isEdited, type ClusterTarget, type ClusterDto } from "@seo/shared";
import { useState } from "react";
import { button, field } from "../../../_components/ui";
import type { Send } from "./run-view";
import { targetLabel } from "../_utils/target";

type Props = {
  cluster: Pick<ClusterDto, "id" | "target">;
  send: Send;
  loading?: boolean;
  error?: string | null;
  retry?: () => void;
};

export function TargetCard({ cluster, send, loading = false, error = null, retry }: Props) {
  const [editing, setEditing] = useState(false);
  const target = cluster.target ? effective(cluster.target) : null;
  const edited = cluster.target ? isEdited(cluster.target) : false;
  const [kind, setKind] = useState<ClusterTarget["kind"]>(target?.kind ?? "new");
  const [title, setTitle] = useState(target && "title" in target ? target.title : "");
  const [url, setUrl] = useState(target?.kind === "existing" ? target.url : "");
  const [reason, setReason] = useState(target?.reason ?? "");
  if (loading)
    return (
      <section className="card flex flex-col gap-2" aria-label="Đang tải trang đích">
        <div className="skeleton h-4 w-40" />
        <div className="skeleton h-5 w-64" />
      </section>
    );
  if (error)
    return (
      <section className="card flex items-center justify-between gap-3 text-sm">
        <span className="text-danger">Không tải được trang đích: {error}</span>
        {retry && (
          <button type="button" className={button} onClick={retry}>
            Thử lại
          </button>
        )}
      </section>
    );
  const save = async () => {
    const next: ClusterTarget =
      kind === "later"
        ? { kind, reason: reason.trim() || "Chưa đủ dữ liệu để quyết định." }
        : kind === "existing"
          ? { kind, url: url.trim(), title: title.trim(), reason: reason.trim() }
          : { kind, title: title.trim(), reason: reason.trim() };
    await send("research/clusters/" + cluster.id + "/target", "PATCH", { target: next });
    setEditing(false);
  };
  const label = targetLabel(target);
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-line bg-raised/50 px-3 py-2" aria-label="Trang đích của cụm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="font-semibold text-text">Trang đích</span>
          <span
            className={[
              "badge",
              label.tone === "ok"
                ? "badge-accent"
                : label.tone === "new"
                  ? "badge-blue"
                  : label.tone === "later"
                    ? "badge-orange"
                    : "",
            ].join(" ")}
          >
            {label.tag}
          </span>
          {edited && <span className="badge">Đã sửa</span>}
          {target?.kind === "existing" && (
            <a className="truncate font-medium text-accent hover:underline" href={target.url} target="_blank" rel="noreferrer" title={target.url}>
              {target.title || target.url}
            </a>
          )}
          {target?.kind === "new" && <span className="font-medium text-text">{target.title}</span>}
          {target?.kind === "later" && <span className="text-muted">Chưa quyết định trang đích.</span>}
          {!target && <span className="text-muted">AI chưa ghép cụm này với trang nào.</span>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <button type="button" className={`${button} h-7 px-2.5 text-xs`} onClick={() => setEditing((v) => !v)}>
            {editing ? "Đóng" : "Sửa"}
          </button>
          {edited && (
            <button
              type="button"
              className={`${button} h-7 px-2.5 text-xs`}
              onClick={() => send("research/clusters/" + cluster.id + "/target", "PATCH", { target: null })}
            >
              Quay về bản AI
            </button>
          )}
        </div>
      </div>
      {target?.reason && <p className="text-xs text-muted">{target.reason}</p>}
      {editing && (
        <div className="flex flex-col gap-2 rounded-md border p-3">
          <label className="text-sm">
            Loại trang
            <select
              className={field}
              value={kind}
              onChange={(e) => setKind(e.target.value as ClusterTarget["kind"])}
            >
              <option value="existing">Trang hiện có</option>
              <option value="new">Trang mới</option>
              <option value="later">Để sau</option>
            </select>
          </label>
          {kind !== "later" && (
            <label className="text-sm">
              Tiêu đề
              <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
          )}
          {kind === "existing" && (
            <label className="text-sm">
              URL
              <input type="url" className={field} value={url} onChange={(e) => setUrl(e.target.value)} />
            </label>
          )}
          <label className="text-sm">
            Lý do
            <textarea className={field} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button type="button" className={button} onClick={save}>
              Lưu
            </button>
            <button type="button" className={button} onClick={() => setEditing(false)}>
              Hủy
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

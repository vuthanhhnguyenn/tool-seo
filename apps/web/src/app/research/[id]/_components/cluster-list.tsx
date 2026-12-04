"use client"; // clusters by opportunity, with their keywords; tick several to merge, click one to edit

import { effective, isEdited, type ClusterDto, type RunDetailDto } from "@seo/shared";
import { useState } from "react";
import { button, field, primary } from "../../../_components/ui";
import { INTENT } from "../../_components/labels";
import { clusterRows, pickTarget, type ClusterRow, type Tier } from "../_utils/clusters";
import type { Send, SendMany } from "./run-view";
import { SidePanel } from "./side-panel";

const TIER: Record<Tier, string> = { chance: "Nên làm trước", none: "Chưa có hạng", top: "Đã top 4" };

const edited = ({ cluster: c, members }: ClusterRow) =>
  isEdited(c.name) || isEdited(c.intent) || isEdited(c.headKeywordId) || members.some((k) => isEdited(k.clusterId));

/** Vietnamese addresses arrive percent-encoded; a malformed one is shown as it is. */
function readable(url: string) {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

export function ClusterList({ detail, send, sendMany }: { detail: RunDetailDto; send: Send; sendMany: SendMany }) {
  const [open, setOpen] = useState<number | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [tier, setTier] = useState<Tier | "all">("all");
  const [intent, setIntent] = useState("all");
  const all = clusterRows(detail);
  const rows = all.filter((r) => (tier === "all" || r.tier === tier) && (intent === "all" || effective(r.cluster.intent) === intent));
  // Only rows on screen can be merged, so a filter never hides part of a merge.
  const chosen = rows.filter((r) => picked.includes(r.cluster.id));
  const selected = all.find((r) => r.cluster.id === open);

  if (all.length === 0)
    return <p className="text-sm text-muted">{detail.run.status === "done" ? "Chưa có cụm. Cần ít nhất một từ được giữ và đã tra." : "Cụm hiện sau khi tra Google."}</p>;

  async function merge() {
    const target = pickTarget(chosen);
    if (!window.confirm(`Gộp ${chosen.length} cụm vào "${effective(target.cluster.name)}"?`)) return;
    const moving = chosen.filter((r) => r !== target).flatMap((r) => r.members);
    await sendMany(moving.map((k) => ({ path: `research/keywords/${k.id}`, body: { clusterId: target.cluster.id } })));
    setPicked([]);
  }

  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <>
      <div className="grid gap-2 sm:grid-cols-4">
        {(["all", "chance", "none", "top"] as const).map((t) => (
          <button key={t} type="button" className="tile" aria-pressed={tier === t} onClick={() => setTier(t)}>
            <span className="text-2xl font-semibold">{t === "all" ? all.length : all.filter((r) => r.tier === t).length}</span>
            <span>{t === "all" ? "Tất cả cụm" : TIER[t]}</span>
            {t === "chance" && <span className="text-muted">đang hạng 5–20</span>}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Lọc theo ý định" className={field} value={intent} onChange={(e) => setIntent(e.target.value)}>
          <option value="all">Mọi ý định</option>
          {Object.entries(INTENT).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {chosen.length > 0 ? (
          <>
            <button type="button" className={primary} disabled={chosen.length < 2} onClick={merge}>
              Gộp {chosen.length} cụm
            </button>
            <button type="button" className={button} onClick={() => setPicked([])}>
              Bỏ chọn
            </button>
          </>
        ) : (
          <span className="text-sm text-muted">Tick từ 2 cụm để gộp</span>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Không có cụm nào khớp bộ lọc.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th className="check" aria-label="Chọn" />
                <th>Cụm và từ khóa</th>
                <th>Ý định</th>
                <th className="num">Lượt tìm</th>
                <th className="num">Hạng</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const c = row.cluster;
                const kind = effective(c.intent);
                const head = effective(c.headKeywordId);
                return (
                  <tr key={c.id} className="row-link" onClick={() => setOpen(c.id)}>
                    <td className="check" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={`Chọn ${effective(c.name)}`} checked={picked.includes(c.id)} onChange={() => toggle(c.id)} />
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button type="button" className="text-left font-medium" onClick={() => setOpen(c.id)}>
                          {effective(c.name)}
                        </button>
                        {row.tier === "chance" && <span className="badge badge-orange">Nên làm</span>}
                        {c.flagged && !isEdited(c.name) && <span className="badge badge-danger">Cần đặt tên</span>}
                        {edited(row) && <span className="badge">Đã sửa</span>}
                      </div>
                      <ul className="mt-1.5 flex flex-wrap gap-1.5">
                        {row.members.map((k) => (
                          <li key={k.id} className={k.id === head ? "chip chip-head" : "chip"} title={k.id === head ? "Từ khóa chính" : undefined}>
                            {k.text}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td>{kind ? <span className="badge badge-blue">{INTENT[kind]}</span> : <span className="text-muted">—</span>}</td>
                    <td className="num">{row.volume ?? <span className="text-muted">—</span>}</td>
                    <td className="num">{c.ownPosition ?? <span className="text-muted" title="hupuna.com ngoài top 20">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {selected && <ClusterPanel key={selected.cluster.id} row={selected} others={all} send={send} close={() => setOpen(null)} />}
    </>
  );
}

function ClusterPanel({ row, others, send, close }: { row: ClusterRow; others: ClusterRow[]; send: Send; close: () => void }) {
  const c: ClusterDto = row.cluster;
  const [name, setName] = useState<string | null>(null);
  const edit = (body: unknown) => send(`research/clusters/${c.id}`, "PATCH", body);

  return (
    <SidePanel title={effective(c.name)} close={close}>
      <form
        className="flex flex-col gap-1.5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name?.trim()) return;
          await edit({ name });
          setName(null);
        }}
      >
        <label htmlFor="cluster-name">Tên cụm</label>
        <textarea id="cluster-name" className={field} rows={2} value={name ?? effective(c.name)} onChange={(e) => setName(e.target.value)} />
        {name !== null && name.trim() && name !== effective(c.name) && (
          <button type="submit" className={`${primary} self-start`}>
            Lưu tên
          </button>
        )}
      </form>

      <label className="flex flex-col gap-1.5">
        Ý định
        <select className={field} value={effective(c.intent) ?? ""} onChange={(e) => e.target.value && edit({ intent: e.target.value })}>
          <option value="">Chưa rõ</option>
          {Object.entries(INTENT).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>

      <section className="flex flex-col gap-2">
        <h3 className="font-semibold">Từ khóa ({row.members.length})</h3>
        {row.members.map((k) => (
          <div key={k.id} className="flex flex-col gap-2 rounded-lg border p-3">
            <div className="flex items-start justify-between gap-2">
              <span className="break-words">{k.text}</span>
              {effective(c.headKeywordId) === k.id ? (
                <span className="badge badge-accent">Chính</span>
              ) : (
                <button type="button" className={button} onClick={() => edit({ headKeywordId: k.id })}>
                  Đặt làm chính
                </button>
              )}
            </div>
            {others.length > 1 && (
              <select aria-label={`Chuyển ${k.text} sang cụm khác`} className={`${field} w-full`} value={c.id} onChange={(e) => send(`research/keywords/${k.id}`, "PATCH", { clusterId: Number(e.target.value) })}>
                {others.map(({ cluster: other }) => (
                  <option key={other.id} value={other.id}>
                    {other.id === c.id ? "Chuyển sang cụm khác…" : effective(other.name)}
                  </option>
                ))}
              </select>
            )}
            {isEdited(k.clusterId) && (
              <button type="button" className="self-start underline" onClick={() => send(`research/keywords/${k.id}`, "PATCH", { reset: true })}>
                Trả về cụm cũ
              </button>
            )}
          </div>
        ))}
      </section>

      {c.reason && (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold">Lý do</h3>
          <p className="text-muted">{c.reason}</p>
        </section>
      )}
      {c.evidence.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">Trang tham chiếu ({c.evidence.length})</summary>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 break-all text-muted">
            {c.evidence.map((u) => (
              <li key={u}>{readable(u)}</li>
            ))}
          </ul>
        </details>
      )}
      {(isEdited(c.name) || isEdited(c.intent) || isEdited(c.headKeywordId)) && (
        <button type="button" className={`${button} self-start`} onClick={() => { setName(null); edit({ reset: true }); }}>
          Quay về bản AI
        </button>
      )}
    </SidePanel>
  );
}

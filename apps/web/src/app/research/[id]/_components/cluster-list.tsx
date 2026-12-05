"use client"; // one table per cluster; tick keywords to move them, tick clusters to merge

import { CompetitorRunsResponseSchema, effective, isEdited, type ClusterDto, type RunDetailDto } from "@seo/shared";
import { useState } from "react";
import { useLoad } from "@/lib/use-load";
import { CompetitorButton } from "./competitor-button";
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
  const [words, setWords] = useState<number[]>([]);
  const [tier, setTier] = useState<Tier | "all">("all");
  const [intent, setIntent] = useState("all");
  const competitors = useLoad(CompetitorRunsResponseSchema, "competitors/runs?limit=100&offset=0");
  // Runs come newest first, so the first one found per cluster is the latest.
  const competitorRun = (clusterId: number) => competitors.data?.items.find((r) => r.clusterId === clusterId)?.id;
  const all = clusterRows(detail);
  const rows = all.filter((r) => (tier === "all" || r.tier === tier) && (intent === "all" || effective(r.cluster.intent) === intent));
  // Only what is on screen can be merged or moved, so a filter never hides part of an edit.
  const chosen = rows.filter((r) => picked.includes(r.cluster.id));
  const moving = rows.flatMap((r) => r.members).filter((k) => words.includes(k.id));
  const selected = all.find((r) => r.cluster.id === open);

  if (all.length === 0)
    return <p className="text-sm text-muted">{detail.run.status === "done" ? "Chưa có cụm. Cần ít nhất một từ được giữ và đã tra." : "Cụm hiện sau khi tra Google."}</p>;

  async function merge() {
    const target = pickTarget(chosen);
    if (!window.confirm(`Gộp ${chosen.length} cụm vào "${effective(target.cluster.name)}"?`)) return;
    const members = chosen.filter((r) => r !== target).flatMap((r) => r.members);
    await sendMany(members.map((k) => ({ path: `research/keywords/${k.id}`, body: { clusterId: target.cluster.id } })));
    setPicked([]);
  }

  async function move(clusterId: number) {
    await sendMany(moving.map((k) => ({ path: `research/keywords/${k.id}`, body: { clusterId } })));
    setWords([]);
  }

  const flip = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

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
      <div className="toolbar">
        <select aria-label="Lọc theo ý định" className={field} value={intent} onChange={(e) => setIntent(e.target.value)}>
          <option value="all">All intents</option>
          {Object.entries(INTENT).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {moving.length > 0 ? (
          <>
            <span className="text-sm">Đã chọn {moving.length} từ</span>
            <select aria-label="Chuyển từ đã chọn sang cụm" className={field} value="" onChange={(e) => e.target.value && move(Number(e.target.value))}>
              <option value="">Chuyển sang cụm…</option>
              {all.map(({ cluster: c }) => (
                <option key={c.id} value={c.id}>
                  {effective(c.name)}
                </option>
              ))}
            </select>
            <button type="button" className={button} onClick={() => setWords([])}>
              Bỏ chọn
            </button>
          </>
        ) : chosen.length > 0 ? (
          <>
            <button type="button" className={primary} disabled={chosen.length < 2} onClick={merge}>
              Gộp {chosen.length} cụm
            </button>
            <button type="button" className={button} onClick={() => setPicked([])}>
              Bỏ chọn
            </button>
          </>
        ) : (
          <span className="text-sm text-muted">Tick từ khóa để chuyển cụm · tick tên cụm để gộp</span>
        )}
      </div>
      {rows.length === 0 && <p className="text-sm text-muted">Không có cụm nào khớp bộ lọc.</p>}
      {rows.map((row) => {
        const c = row.cluster;
        const kind = effective(c.intent);
        const head = effective(c.headKeywordId);
        return (
          <section key={c.id} className="group-box">
            <header>
              <input type="checkbox" aria-label={`Chọn cụm ${effective(c.name)} để gộp`} checked={picked.includes(c.id)} onChange={() => setPicked((p) => flip(p, c.id))} />
              <button type="button" className="text-left font-semibold" onClick={() => setOpen(c.id)} title="Sửa tên, ý định, xem lý do">
                {effective(c.name)}
              </button>
              {row.tier === "chance" && <span className="badge badge-orange">Nên làm</span>}
              {c.flagged && !isEdited(c.name) && <span className="badge badge-danger">Cần đặt tên</span>}
              {edited(row) && <span className="badge">Đã sửa</span>}
              <span className="ml-auto flex flex-wrap items-center gap-3 text-sm text-muted">
                {kind && <span className="badge badge-blue">{INTENT[kind]}</span>}
                <span>{row.volume ?? "—"} lượt</span>
                <span>Hạng {c.ownPosition ?? "—"}</span>
                <button type="button" className="underline" onClick={() => setOpen(c.id)}>
                  Sửa
                </button>
                <CompetitorButton clusterId={c.id} existing={competitorRun(c.id)} />
              </span>
            </header>
            <table className="table">
              <tbody>
                {row.members.map((k) => (
                  <tr key={k.id}>
                    <td className="check">
                      <input type="checkbox" aria-label={`Chọn ${k.text}`} checked={words.includes(k.id)} onChange={() => setWords((w) => flip(w, k.id))} />
                    </td>
                    <td>
                      {k.text}
                      {isEdited(k.clusterId) && <span className="badge ml-2">Đã chuyển</span>}
                    </td>
                    <td className="num">{k.volume ?? <span className="text-muted">—</span>}</td>
                    <td className="action">
                      {k.id === head ? (
                        <span className="badge badge-accent">Chính</span>
                      ) : (
                        <button type="button" className="link" onClick={() => send(`research/clusters/${c.id}`, "PATCH", { headKeywordId: k.id })}>
                          Đặt làm chính
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
      {selected && <ClusterPanel key={selected.cluster.id} row={selected} send={send} close={() => setOpen(null)} />}
    </>
  );
}

function ClusterPanel({ row, send, close }: { row: ClusterRow; send: Send; close: () => void }) {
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

      <p className="text-muted">Chuyển từ khóa hoặc đổi từ chính ngay trong bảng của cụm.</p>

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

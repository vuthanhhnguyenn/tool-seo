"use client"; // clusters on the left, the words of the chosen one on the right

import { CompetitorRunsResponseSchema, effective, isEdited, isWholeCatalog, type ProductGroupDto, type RunDetailDto } from "@seo/shared";
import { useState } from "react";
import { startFromCluster } from "@/lib/competitor-handoff";
import { useList } from "@/lib/use-load";
import { button, field, Pagination, primary, Problem } from "../../../_components/ui";
import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";
import { BUSY, INTENT, SOURCE } from "../../_components/labels";
import { clusterRows, type ClusterRow } from "../_utils/clusters";
import { locationRows } from "../_utils/locations";
import { CHIPS, chipCounts, followAi, inView, keyToView, lean, tileCounts, unsure, viewToKey, visible, type Chip, type Sort, type View } from "../_utils/workspace";
import { BulkBar } from "./bulk-bar";
import { ClusterPanel } from "./cluster-panel";
import { CompetitorButton } from "./competitor-button";
import { KeywordPanel } from "./keyword-panel";
import { PickDialog } from "./pick-dialog";
import { StatTiles } from "./stat-tiles";
import { TargetCard } from "./target-card";
import { countUnmapped } from "../_utils/target";
import { LocationGather } from "./location-gather";
import type { Send, SendMany } from "./run-view";

const SIDE: [View, string][] = [
  ["all", "Tất cả từ"],
  ["review", "Cần xem"],
  ["drop", "Đã loại"],
];

/** The run group and every group below it. */
function subGroups(groups: ProductGroupDto[], root: number) {
  if (groups.some((g) => g.id === root && isWholeCatalog(g.name))) return groups;
  const ids = [root];
  for (let i = 0; i < ids.length; i++)
    for (const g of groups) if (g.parentId === ids[i] && !ids.includes(g.id)) ids.push(g.id);
  return groups.filter((g) => ids.includes(g.id));
}

type Props = { detail: RunDetailDto; groups: ProductGroupDto[]; view: View; show: (view: View) => void; send: Send; sendMany: SendMany; sending: boolean; reload: () => void };

export function Workspace({ detail, groups, view, show, send, sendMany, sending, reload }: Props) {
  const [pickedRaw, setPicked] = useState<number[]>([]);
  const [chips, setChips] = useState<Chip[]>([]);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort | null>(null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [word, setWord] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [pickMode, setPickMode] = useState<"competitor" | "writing" | null>(null);
  const competitors = useList(CompetitorRunsResponseSchema, "competitors/runs?limit=100&offset=0");

  // Ids of words a rerun or merge removed would otherwise stay in the basket, counted but never shown.
  const picked = pickedRaw.filter((id) => detail.keywords.some((k) => k.id === id));
  const clusters = clusterRows(detail);
  const places = locationRows(detail.keywords);
  // A cluster or place that disappeared (merged, rerun, all words moved) falls back to the full list.
  const current = typeof view === "number" ? clusters.find((r) => r.cluster.id === view) : undefined;
  const emptyPlace = typeof view === "object" && !detail.keywords.some((k) => inView(k, view));
  const shown: View = (typeof view === "number" && !current) || emptyPlace ? "all" : view;
  const viewKey = viewToKey(shown);
  const rows = visible(detail.keywords, shown, chips, search, sort);
  const pageCount = Math.ceil(rows.length / pageSize);
  const safePage = pageCount > 0 ? Math.min(page, pageCount - 1) : 0;
  const pageRows = rows.slice(safePage * pageSize, (safePage + 1) * pageSize);
  // Only rows on screen are changed, so a filter never hides part of a bulk edit.
  const chosen = rows.filter((k) => picked.includes(k.id));
  const count = (v: View) => detail.keywords.filter((k) => inView(k, v)).length;
  const tabs = chipCounts(visible(detail.keywords, shown, [], search, null));
  const clusterName = (id: number | null) => {
    const row = clusters.find((r) => r.cluster.id === id);
    return row ? row.title : "";
  };
  const selectedWord = detail.keywords.find((k) => k.id === word);
  const selectedCluster = detail.clusters.find((c) => c.id === editing);
  const mapTargets = () => {
    const edited = detail.clusters.filter((c) => c.target && isEdited(c.target)).length;
    const overwrite = edited > 0 && window.confirm("Chạy lại ghép trang sẽ mất " + edited + " chỉnh sửa. Bạn vẫn muốn chạy lại?");
    if (edited > 0 && !overwrite) return;
    void send("research/runs/" + detail.run.id + "/map", "POST", { overwriteEdited: overwrite });
  };

  // The basket of picked words survives a change of cluster, place or filter.
  const go = (v: View) => {
    setPage(0);
    show(v);
  };
  const unpick = (ids: number[]) => setPicked((p) => p.filter((id) => !ids.includes(id)));
  const patch = async (body: (id: number) => unknown, ids = chosen.map((k) => k.id)) => {
    await sendMany(ids.map((id) => ({ path: `research/keywords/${id}`, body: body(id) })));
    unpick(ids);
  };
  const order = (by: Sort["by"]) => {
    setPage(0);
    setSort((s) => (s?.by === by ? { by, down: !s.down } : { by, down: by === "volume" }));
  };
  const arrow = (by: Sort["by"]) => (sort?.by === by ? (sort.down ? " ▼" : " ▲") : "");

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <nav aria-label="Cụm từ khóa" className="card hidden flex-col gap-1 lg:sticky lg:top-4 lg:flex">
        {SIDE.map(([id, label]) => (
          <NavItem key={String(id)} label={label} count={count(id)} active={shown === id} onClick={() => go(id)} />
        ))}
        <p className="mt-3 px-2 text-xs font-semibold text-muted">Cụm ({clusters.length})</p>
        {clusters.length === 0 && <p className="px-2 text-sm text-muted">Chưa có cụm.</p>}
        {clusters.map((r) => (
          <NavItem
            key={r.cluster.id}
            label={r.title}
            count={r.members.length}
            active={shown === r.cluster.id}
            onClick={() => go(r.cluster.id)}
          />
        ))}
        <p className="mt-3 px-2 text-xs font-semibold text-muted">Địa điểm</p>
        {!places.gathered ? (
          <NavItem label="Chưa gom địa điểm" count={places.pending} active={viewKey === viewToKey({ location: null })} onClick={() => go({ location: null })} />
        ) : (
          <>
            {places.places.map((p) => (
              <NavItem key={p.name} label={p.name} count={p.count} active={viewKey === viewToKey({ location: p.name })} onClick={() => go({ location: p.name })} />
            ))}
            {places.none > 0 && (
              <NavItem label="Không có địa điểm" count={places.none} active={viewKey === viewToKey({ location: "" })} onClick={() => go({ location: "" })} />
            )}
            {places.pending > 0 && (
              <NavItem label="Chưa gom" count={places.pending} active={viewKey === viewToKey({ location: null })} onClick={() => go({ location: null })} />
            )}
          </>
        )}
        <NavItem label="Ghi chú" count={detail.run.notes.length} active={shown === "notes"} onClick={() => go("notes")} />
      </nav>

      <div className="flex min-w-0 flex-col gap-3">
      <StatTiles counts={tileCounts(detail.keywords, clusters.length)} unmapped={countUnmapped(detail.clusters)} view={shown} firstCluster={clusters[0]?.cluster.id ?? null} show={go} map={mapTargets} mapBusy={sending} />
      <section className="card flex min-w-0 flex-col gap-3">
        {competitors.error && <Problem message={competitors.error} retry={competitors.reload} />}
        <select aria-label="Chọn cụm hoặc danh sách" className={`${field} lg:hidden`} value={viewKey} onChange={(e) => go(keyToView(e.target.value))}>
          {SIDE.map(([id, label]) => (
            <option key={String(id)} value={viewToKey(id)}>
              {label} ({count(id)})
            </option>
          ))}
          {clusters.map((r) => (
            <option key={r.cluster.id} value={viewToKey(r.cluster.id)}>
              {r.title} ({r.members.length})
            </option>
          ))}
          {!places.gathered ? (
            <option value={viewToKey({ location: null })}>Chưa gom địa điểm ({places.pending})</option>
          ) : (
            <>
              {places.places.map((p) => (
                <option key={p.name} value={viewToKey({ location: p.name })}>
                  {p.name} ({p.count})
                </option>
              ))}
              {places.none > 0 && <option value={viewToKey({ location: "" })}>Không có địa điểm ({places.none})</option>}
              {places.pending > 0 && <option value={viewToKey({ location: null })}>Chưa gom ({places.pending})</option>}
            </>
          )}
          <option value="notes">Ghi chú ({detail.run.notes.length})</option>
        </select>

        {current && (
          <ClusterHead
            row={current}
            done={detail.run.status === "done"}
            others={clusters.filter((r) => r !== current)}
            competitorRun={competitors.data?.items.find((r) => r.clusterId === current.cluster.id)?.id}
            edit={() => setEditing(current.cluster.id)}
            send={send}
            write={() => {
              setPicked(current.members.map((k) => k.id));
              setPickMode("writing");
            }}
            merge={async (target) => {
              if (!window.confirm(`Gộp cụm này vào "${clusterName(target)}"?`)) return;
              await patch(() => ({ clusterId: target }), current.members.map((k) => k.id));
              show(target);
            }}
          />
        )}

        {shown === "notes" ? (
          detail.run.notes.length === 0 ? (
            <p className="text-sm text-muted">Lượt chạy này không có ghi chú.</p>
          ) : (
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              {detail.run.notes.map((n, i) => (
                <li key={i}>{n.replace(/^[A-Z]{1,3}-\d+:\s*/, "")}</li>
              ))}
            </ul>
          )
        ) : (
          <>
            {shown === "review" && followAi(detail.keywords).length > 0 && (
              <button
                type="button"
                className={`${primary} self-start`}
                disabled={sending}
                onClick={() => sendMany(followAi(detail.keywords).map(({ id, status }) => ({ path: `research/keywords/${id}`, body: { status } })))}
              >
                Làm theo gợi ý AI ({followAi(detail.keywords).length})
              </button>
            )}
            {typeof shown === "object" && (
              <LocationGather runId={detail.run.id} gathered={places.gathered} busy={BUSY.includes(detail.run.status)} onFinished={reload} />
            )}
            <div className="flex flex-col gap-2">
              <input
                type="search"
                aria-label="Tìm từ khóa"
                placeholder="Tìm từ khóa"
                className={`${field} w-full`}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
              />
              <div className="flex items-center gap-2">
                {CHIPS.map(([id, label, hint]) => (
                  <button
                    key={id}
                    type="button"
                    title={hint}
                    aria-pressed={chips.includes(id)}
                    className={`${button} min-w-0 flex-1 truncate px-2`}
                    onClick={() => {
                      setChips((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
                      setPage(0);
                    }}
                  >
                    {label} <span className="tabular-nums text-muted">{tabs[id]}</span>
                  </button>
                ))}
              </div>
            </div>
            {rows.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">{search || chips.length ? "Không có từ nào khớp bộ lọc." : "Không có từ nào."}</p>
            ) : (
              <div className="table-region" role="region" aria-label="Bảng từ khóa">
                <p className="table-scroll-hint">Vuốt ngang để xem đầy đủ các cột.</p>
                <div className="table-scroll" tabIndex={0}>
                  <table className="table min-w-[40rem]">
                    <thead>
                      <tr>
                        <th className="check">
                          <label className="check-hit">
                            <input type="checkbox" aria-label="Chọn tất cả đang hiện" checked={chosen.length === rows.length} onChange={(e) => (e.target.checked ? setPicked((p) => [...p, ...rows.map((k) => k.id).filter((id) => !p.includes(id))]) : unpick(rows.map((k) => k.id)))} />
                          </label>
                        </th>
                        <th aria-sort={sort?.by === "text" ? (sort.down ? "descending" : "ascending") : "none"}>
                          <button type="button" onClick={() => order("text")}>Từ khóa{arrow("text")}</button>
                        </th>
                        <th className="num" aria-sort={sort?.by === "volume" ? (sort.down ? "descending" : "ascending") : "none"}>
                          <button type="button" onClick={() => order("volume")}>Lượt tìm{arrow("volume")}</button>
                        </th>
                        <th className="w-32">Ghi chú</th>
                        {shown === "review" && <th>Quyết định</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.map((k) => {
                        const status = effective(k.status);
                        const head = current && effective(current.cluster.headKeywordId) === k.id;
                        return (
                          <tr key={k.id} className={`row-link ${picked.includes(k.id) ? "bg-accent/10" : ""}`} onClick={() => setWord(k.id)}>
                            <td className="check" onClick={(e) => e.stopPropagation()}>
                              <label className="check-hit">
                                <input type="checkbox" aria-label={`Chọn ${k.text}`} checked={picked.includes(k.id)} onChange={() => setPicked((p) => (p.includes(k.id) ? p.filter((x) => x !== k.id) : [...p, k.id]))} />
                              </label>
                            </td>
                            <td>
                              <button type="button" className="text-left font-medium" onClick={() => setWord(k.id)}>
                                {k.text}
                              </button>
                              {head && <span className="badge badge-blue ml-2">Từ chính</span>}
                              {status === "review" && lean(k) && (
                                <span className={`badge ml-2 ${lean(k) === "keep" ? "badge-accent" : "badge-danger"}`}>AI: nên {lean(k) === "keep" ? "giữ" : "loại"}</span>
                              )}
                              {(isEdited(k.status) || isEdited(k.clusterId)) && <span className="badge ml-2">Đã sửa</span>}
                              <div className="flex flex-wrap items-center gap-1 text-xs text-muted">
                                <StatusBadge {...statusInfo("keyword", status)} />
                                {[SOURCE[k.source], current ? "" : clusterName(effective(k.clusterId))].filter(Boolean).join(" · ")}
                                {status === "review" && k.reason ? ` · ${k.reason}` : ""}
                              </div>
                            </td>
                            <td className="num">{k.volume !== null ? k.volume.toLocaleString("vi-VN") : <span className="text-muted">chưa có số</span>}</td>
                            <td>{unsure(k) && <StatusBadge tone="wait" label="AI chưa chắc" />}</td>
                            {shown === "review" && (
                              <td onClick={(e) => e.stopPropagation()}>
                                <span className="flex gap-1.5">
                                  <button type="button" className={button} disabled={sending} onClick={() => send(`research/keywords/${k.id}`, "PATCH", { status: "keep" })}>
                                    Giữ
                                  </button>
                                  <button type="button" className={button} disabled={sending} onClick={() => send(`research/keywords/${k.id}`, "PATCH", { status: "drop" })}>
                                    Loại
                                  </button>
                                </span>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {rows.length > 0 && (
              <Pagination
                total={rows.length}
                page={safePage}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(0);
                }}
              />
            )}
            {picked.length > 0 && (
              <BulkBar
                picked={picked.length}
                chosen={chosen.length}
                sending={sending}
                done={detail.run.status === "done"}
                clusters={clusters.map(({ cluster: c, title }) => ({ id: c.id, title }))}
                canSetHead={current !== undefined && chosen.length === 1}
                keep={() => patch(() => ({ status: "keep" }))}
                drop={() => patch(() => ({ status: "drop" }))}
                moveTo={(id) => patch(() => ({ clusterId: id }))}
                setHead={async () => {
                  if (!current) return;
                  await send(`research/clusters/${current.cluster.id}`, "PATCH", { headKeywordId: chosen[0].id });
                  unpick([chosen[0].id]);
                }}
                clear={() => setPicked([])}
                competitor={() => setPickMode("competitor")}
                write={() => setPickMode("writing")}
              />
            )}
          </>
        )}
      </section>
      </div>
      {selectedWord && (
        <KeywordPanel
          key={selectedWord.id}
          keyword={selectedWord}
          groups={subGroups(groups, detail.run.groupId)}
          competitors={competitors.data?.items ?? []}
          places={places.places.map((p) => p.name)}
          send={send}
          close={() => setWord(null)}
        />
      )}
      {pickMode && (
        <PickDialog
          detail={detail}
          pickedIds={picked}
          competitors={competitors.data?.items ?? []}
          competitorsReady={competitors.data !== null || competitors.error !== null}
          mode={pickMode}
          onClose={() => setPickMode(null)}
          onRemove={(id) => unpick([id])}
          onDone={() => {
            setPickMode(null);
            setPicked([]);
          }}
        />
      )}
      {selectedCluster && <ClusterPanel key={selectedCluster.id} cluster={selectedCluster} send={send} close={() => setEditing(null)} />}
    </div>
  );
}

function NavItem({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-current={active ? "true" : undefined} onClick={onClick} className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${active ? "bg-accent text-on-accent" : "hover:bg-raised"}`}>
      <span className="min-w-0 flex-1 truncate" title={label}>{label}</span>
      <span className={`tabular-nums ${active ? "" : "text-muted"}`}>{count}</span>
    </button>
  );
}

type HeadProps = { row: ClusterRow; done: boolean; others: ClusterRow[]; competitorRun?: number; edit: () => void; merge: (target: number) => void; write: () => void; send: Send };

function ClusterHead({ row, done, others, competitorRun, edit, merge, write, send }: HeadProps) {
  const c = row.cluster;
  const kind = effective(c.intent);
  const showTopic = row.topic.trim().toLowerCase() !== row.title.trim().toLowerCase();
  return (
    <header className="flex flex-col gap-2.5 border-b pb-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold break-words">{row.title}</h2>
            {kind && <span className="badge badge-blue">{INTENT[kind]}</span>}
            {!done && <span className="badge">Cụm dự kiến</span>}
            {c.flagged && !isEdited(c.name) && <StatusBadge tone="wait" label="Cần đặt tên" />}
            {(isEdited(c.name) || isEdited(c.intent) || isEdited(c.headKeywordId)) && <span className="badge">Đã sửa</span>}
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
            {showTopic && <span>Chủ đề: {row.topic} ·</span>}
            <span>Tổng lượt tìm: {row.volume !== null ? row.volume.toLocaleString("vi-VN") : "chưa có số"}</span>
          </p>
        </div>
        {done && (
          <div className="flex items-center gap-2">
            <button type="button" className={`${primary} whitespace-nowrap`} onClick={write}>
              Viết bài cho cụm này
            </button>
            <details className="menu">
              <summary className={`${button} whitespace-nowrap`}>Thêm</summary>
              <div>
                <button type="button" onClick={edit}>
                  Sửa cụm
                </button>
                {others.length > 0 && (
                  <select aria-label="Gộp cụm này vào cụm khác" className={`${field} w-full`} value="" onChange={(e) => e.target.value && merge(Number(e.target.value))}>
                    <option value="">Gộp vào…</option>
                    {others.map((r) => (
                      <option key={r.cluster.id} value={r.cluster.id}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                )}
                <div className="px-2.5 py-1">
                  <CompetitorButton start={() => startFromCluster(c.id)} existing={competitorRun} />
                </div>
              </div>
            </details>
          </div>
        )}
      </div>
      {c.reason && (
        <p className="line-clamp-2 text-xs text-muted break-words" title={c.reason}>
          {c.reason}
        </p>
      )}
      <TargetCard cluster={c} send={send} />
    </header>
  );
}

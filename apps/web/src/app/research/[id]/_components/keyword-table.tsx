"use client"; // keyword review: a table to scan, a panel to edit status and product group

import { effective, isEdited, type KeywordDto, type ProductGroupDto, type RunDetailDto } from "@seo/shared";
import { useState } from "react";
import { button, field, primary } from "../../../_components/ui";
import { DROP, KEYWORD_STATUS, SERP, SOURCE } from "../../_components/labels";
import type { Send, SendMany } from "./run-view";
import { SidePanel } from "./side-panel";

type Filter = "all" | KeywordDto["status"]["ai"];

const TONE: Record<KeywordDto["status"]["ai"], string> = {
  new: "badge",
  keep: "badge badge-accent",
  drop: "badge badge-danger",
  review: "badge badge-orange",
};

/** The run group and every group below it. */
function subGroups(groups: ProductGroupDto[], root: number) {
  const ids = [root];
  for (let i = 0; i < ids.length; i++)
    for (const g of groups) if (g.parentId === ids[i] && !ids.includes(g.id)) ids.push(g.id);
  return groups.filter((g) => ids.includes(g.id));
}

export function KeywordTable({ detail, groups, send, sendMany }: { detail: RunDetailDto; groups: ProductGroupDto[]; send: Send; sendMany: SendMany }) {
  const [picked, setPicked] = useState<number[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [group, setGroup] = useState<number | "all">("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const options = subGroups(groups, detail.run.groupId);
  const wanted = search.trim().toLowerCase();
  const rows = detail.keywords.filter(
    (k) =>
      (filter === "all" || effective(k.status) === filter) &&
      (group === "all" || effective(k.groupId) === group) &&
      (!wanted || k.text.toLowerCase().includes(wanted)),
  );
  // Only rows on screen are changed, so a filter never hides part of a bulk edit.
  const chosen = rows.filter((k) => picked.includes(k.id));
  const mark = async (status: "keep" | "drop") => {
    await sendMany(chosen.map((k) => ({ path: `research/keywords/${k.id}`, body: { status } })));
    setPicked([]);
  };
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const count = (s: Filter) => detail.keywords.filter((k) => s === "all" || effective(k.status) === s).length;
  const edit = (id: number, body: unknown) => send(`research/keywords/${id}`, "PATCH", body);
  const groupName = (id: number | null) => groups.find((g) => g.id === id)?.name;
  const selected = detail.keywords.find((k) => k.id === open);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "review", "keep", "drop"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={filter === s} className={button} onClick={() => setFilter(s)}>
            {s === "all" ? "Tất cả" : KEYWORD_STATUS[s]} ({count(s)})
          </button>
        ))}
        <input type="search" aria-label="Tìm từ khóa" placeholder="Tìm từ khóa" className={`${field} min-w-40 flex-1`} value={search} onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Lọc theo nhóm con" className={`${field} max-w-full`} value={group} onChange={(e) => setGroup(e.target.value === "all" ? "all" : Number(e.target.value))}>
          <option value="all">Mọi nhóm</option>
          {options.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </div>
      {chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Đã chọn {chosen.length}</span>
          <button type="button" className={primary} onClick={() => mark("keep")}>
            Giữ
          </button>
          <button type="button" className={button} onClick={() => mark("drop")}>
            Loại
          </button>
          <button type="button" className={button} onClick={() => setPicked([])}>
            Bỏ chọn
          </button>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Không có từ nào.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th className="check">
                  <input type="checkbox" aria-label="Chọn tất cả đang hiện" checked={chosen.length === rows.length} onChange={(e) => setPicked(e.target.checked ? rows.map((k) => k.id) : [])} />
                </th>
                <th>Từ khóa</th>
                <th>Trạng thái</th>
                <th>Nhóm</th>
                <th className="num">Lượt tìm</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((k) => {
                const status = effective(k.status);
                return (
                  <tr key={k.id} className="row-link" onClick={() => setOpen(k.id)}>
                    <td className="check" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={`Chọn ${k.text}`} checked={picked.includes(k.id)} onChange={() => toggle(k.id)} />
                    </td>
                    <td>
                      <button type="button" className="text-left font-medium" onClick={() => setOpen(k.id)}>
                        {k.text}
                      </button>
                      <div className="text-muted">{[SOURCE[k.source], SERP[k.serpState]].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={TONE[status]}>{KEYWORD_STATUS[status]}</span>
                        {(isEdited(k.status) || isEdited(k.groupId)) && <span className="badge">Đã sửa</span>}
                        {status === "review" && (
                          <span className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <button type="button" className={button} onClick={() => edit(k.id, { status: "keep" })}>
                              Giữ
                            </button>
                            <button type="button" className={button} onClick={() => edit(k.id, { status: "drop" })}>
                              Loại
                            </button>
                          </span>
                        )}
                      </div>
                    </td>
                    <td>{groupName(effective(k.groupId)) ?? <span className="text-muted">—</span>}</td>
                    <td className="num">{k.volume ?? <span className="text-muted">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {selected && (
        <SidePanel title={selected.text} close={() => setOpen(null)}>
          <label className="flex flex-col gap-1.5">
            Trạng thái
            <select className={field} value={effective(selected.status)} onChange={(e) => edit(selected.id, { status: e.target.value })}>
              {Object.entries(KEYWORD_STATUS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            Nhóm sản phẩm
            <select className={`${field} w-full`} value={effective(selected.groupId) ?? ""} onChange={(e) => edit(selected.id, { groupId: e.target.value ? Number(e.target.value) : null })}>
              <option value="" disabled={selected.groupId.ai !== null}>
                Chưa gắn
              </option>
              {options.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <section className="flex flex-col gap-1">
            <h3 className="font-semibold">Lý do</h3>
            <p className="text-muted">
              {selected.dropReason && effective(selected.status) === "drop" && <b>{DROP[selected.dropReason as keyof typeof DROP]}. </b>}
              {selected.reason ?? "Chưa có lý do."}
              {selected.confidence !== null && ` (độ chắc ${Math.round(selected.confidence * 100)}%)`}
            </p>
          </section>
          {(isEdited(selected.status) || isEdited(selected.groupId)) && (
            <button type="button" className={`${button} self-start`} onClick={() => edit(selected.id, { reset: true })}>
              Quay về bản AI
            </button>
          )}
        </SidePanel>
      )}
    </>
  );
}

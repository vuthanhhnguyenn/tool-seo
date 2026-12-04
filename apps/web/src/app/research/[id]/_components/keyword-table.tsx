"use client"; // keyword review: status and product group are editable

import { effective, isEdited, type KeywordDto, type ProductGroupDto, type RunDetailDto } from "@seo/shared";
import { useState } from "react";
import { button, Card, field } from "../../../_components/ui";
import { DROP, KEYWORD_STATUS, SERP, SOURCE } from "../../_components/labels";
import type { Send } from "./run-view";

type Filter = "all" | KeywordDto["status"]["ai"];

/** The run group and every group below it. */
function subGroups(groups: ProductGroupDto[], root: number) {
  const ids = [root];
  for (let i = 0; i < ids.length; i++)
    for (const g of groups) if (g.parentId === ids[i] && !ids.includes(g.id)) ids.push(g.id);
  return groups.filter((g) => ids.includes(g.id));
}

export function KeywordTable({ detail, groups, send }: { detail: RunDetailDto; groups: ProductGroupDto[]; send: Send }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [group, setGroup] = useState<number | "all">("all");
  const options = subGroups(groups, detail.run.groupId);
  const rows = detail.keywords.filter(
    (k) => (filter === "all" || effective(k.status) === filter) && (group === "all" || effective(k.groupId) === group),
  );
  const count = (s: Filter) => detail.keywords.filter((k) => s === "all" || effective(k.status) === s).length;
  const edit = (id: number, body: unknown) => send(`research/keywords/${id}`, "PATCH", body);

  return (
    <Card title={`Từ khóa (${detail.keywords.length})`}>
      <div className="flex flex-wrap gap-2">
        {(["all", "review", "keep", "drop"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={filter === s} className={`${button} ${filter === s ? "font-semibold" : ""}`} onClick={() => setFilter(s)}>
            {s === "all" ? "Tất cả" : KEYWORD_STATUS[s]} ({count(s)})
          </button>
        ))}
        <select aria-label="Lọc theo nhóm con" className={field} value={group} onChange={(e) => setGroup(e.target.value === "all" ? "all" : Number(e.target.value))}>
          <option value="all">Mọi nhóm</option>
          {options.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm">Không có từ nào.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th className="p-1">Từ khóa</th>
                <th className="p-1">Trạng thái</th>
                <th className="p-1">Nhóm</th>
                <th className="p-1">Lý do của AI</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((k) => {
                const edited = isEdited(k.status) || isEdited(k.groupId);
                return (
                  <tr key={k.id} className="border-t align-top">
                    <td className="p-1">
                      {k.text}
                      <div className="opacity-60">
                        {[SOURCE[k.source], SERP[k.serpState]].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td className="p-1">
                      <select aria-label={`Trạng thái ${k.text}`} className={field} value={effective(k.status)} onChange={(e) => edit(k.id, { status: e.target.value })}>
                        {Object.entries(KEYWORD_STATUS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                      {edited && (
                        <div className="mt-1">
                          đã sửa{" "}
                          <button type="button" className="underline" onClick={() => edit(k.id, { reset: true })}>
                            Quay về bản AI
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="p-1">
                      <select aria-label={`Nhóm ${k.text}`} className={`${field} max-w-48`} value={effective(k.groupId) ?? ""} onChange={(e) => edit(k.id, { groupId: e.target.value ? Number(e.target.value) : null })}>
                        <option value="" disabled={k.groupId.ai !== null}>
                          Chưa gắn
                        </option>
                        {options.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-1">
                      {k.dropReason && effective(k.status) === "drop" && <b>{DROP[k.dropReason as keyof typeof DROP]}. </b>}
                      {k.reason}
                      {k.confidence !== null && <span className="opacity-60"> ({Math.round(k.confidence * 100)}%)</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

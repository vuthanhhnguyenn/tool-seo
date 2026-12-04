"use client"; // clusters with reason and company position; name, head, intent and members are editable

import { effective, isEdited, type ClusterDto, type RunDetailDto } from "@seo/shared";
import { useState } from "react";
import { button, Card, field } from "../../../_components/ui";
import { INTENT } from "../../_components/labels";
import type { Send } from "./run-view";

export function ClusterList({ detail, send }: { detail: RunDetailDto; send: Send }) {
  if (detail.clusters.length === 0)
    return detail.run.status === "done" ? (
      <Card title="Cụm từ khóa">
        <p className="text-sm">Chưa có cụm nào. Cần ít nhất một từ được giữ và đã tra.</p>
      </Card>
    ) : null;
  return (
    <Card title={`Cụm từ khóa (${detail.clusters.length})`}>
      {detail.clusters.map((c) => (
        <Cluster key={c.id} cluster={c} detail={detail} send={send} />
      ))}
    </Card>
  );
}

function Cluster({ cluster: c, detail, send }: { cluster: ClusterDto; detail: RunDetailDto; send: Send }) {
  const [name, setName] = useState<string | null>(null);
  const members = detail.keywords.filter((k) => effective(k.clusterId) === c.id);
  const intent = effective(c.intent);
  const edit = (body: unknown) => send(`research/clusters/${c.id}`, "PATCH", body);
  const edited = isEdited(c.name) || isEdited(c.intent) || isEdited(c.headKeywordId);

  return (
    <article className="flex flex-col gap-2 border-t pt-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Tên cụm" className={`${field} font-semibold`} value={name ?? effective(c.name)} onChange={(e) => setName(e.target.value)} />
        {name !== null && name.trim() && name !== effective(c.name) && (
          <button type="button" className={button} onClick={async () => { await edit({ name }); setName(null); }}>
            Lưu tên
          </button>
        )}
        <select aria-label="Ý định tìm kiếm" className={field} value={intent ?? ""} onChange={(e) => e.target.value && edit({ intent: e.target.value })}>
          <option value="">Chưa rõ ý định</option>
          {Object.entries(INTENT).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span>{c.ownPosition === null ? "hupuna.com không trong top 20" : `hupuna.com ở vị trí ${c.ownPosition}`}</span>
        {c.flagged && <span className="text-red-600">Cần đặt tên tay</span>}
        {edited && (
          <span>
            đã sửa{" "}
            <button type="button" className="underline" onClick={() => { setName(null); edit({ reset: true }); }}>
              Quay về bản AI
            </button>
          </span>
        )}
      </div>
      <ul className="flex flex-col gap-1">
        {members.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              <input type="radio" name={`head-${c.id}`} checked={effective(c.headKeywordId) === k.id} onChange={() => edit({ headKeywordId: k.id })} />
              {k.text}
            </label>
            <select aria-label={`Chuyển ${k.text} sang cụm khác`} className={field} value={c.id} onChange={(e) => send(`research/keywords/${k.id}`, "PATCH", { clusterId: Number(e.target.value) })}>
              {detail.clusters.map((other) => (
                <option key={other.id} value={other.id}>
                  {effective(other.name)}
                </option>
              ))}
            </select>
            {isEdited(k.clusterId) && (
              <button type="button" className="underline" onClick={() => send(`research/keywords/${k.id}`, "PATCH", { reset: true })}>
                Quay về cụm của AI
              </button>
            )}
          </li>
        ))}
      </ul>
      {members.length === 0 && <p>Cụm đang trống.</p>}
      {c.reason && <p className="opacity-70">Lý do: {c.reason}</p>}
      {c.evidence.length > 0 && (
        <details>
          <summary>Trang làm bằng chứng</summary>
          <ul className="list-disc pl-5 break-all">
            {c.evidence.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

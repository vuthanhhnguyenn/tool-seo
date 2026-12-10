"use client"; // rename a cluster, change its intent, read why the AI built it

import { effective, isEdited, type ClusterDto } from "@seo/shared";
import { useState } from "react";
import { button, field, primary } from "../../../_components/ui";
import { INTENT } from "../../_components/labels";
import type { Send } from "./run-view";
import { SidePanel } from "./side-panel";

/** Vietnamese addresses arrive percent-encoded; a malformed one is shown as it is. */
function readable(url: string) {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

export function ClusterPanel({ cluster: c, send, close }: { cluster: ClusterDto; send: Send; close: () => void }) {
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
        <label htmlFor="cluster-name">Chủ đề cụm</label>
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

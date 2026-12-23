"use client";

import type { ClaudeSource, ClaudeSourceItem } from "@seo/shared";

const KINDS = [
  { type: "keywords", label: "Nghiên cứu từ khóa" },
  { type: "competitors", label: "Nghiên cứu đối thủ" },
] as const;
const day = new Intl.DateTimeFormat("vi-VN", { day: "numeric", month: "numeric" });

export const sourceKey = (source: ClaudeSource) => `${source.type}:${source.id}`;

/** Reads "keywords:40", the form used in links from the research pages. */
export function readSource(text: string | null): ClaudeSource | null {
  const match = /^(keywords|competitors):([1-9]\d{0,8})$/.exec(text ?? "");
  return match && { type: match[1] as ClaudeSource["type"], id: Number(match[2]) };
}

export function SourcePicker({ items, value, onChange, className }: {
  items: ClaudeSourceItem[];
  value: ClaudeSource | null;
  onChange: (source: ClaudeSource | null) => void;
  className: string;
}) {
  // A link may name a run older than the ones listed.
  const unlisted = value && !items.some((i) => sourceKey(i) === sourceKey(value)) ? value : null;
  return (
    <select className={className} value={value ? sourceKey(value) : ""} onChange={(event) => onChange(readSource(event.target.value))}>
      <option value="">Không dùng</option>
      {unlisted && <option value={sourceKey(unlisted)}>{`${unlisted.type === "keywords" ? "Từ khóa" : "Đối thủ"}, lượt ${unlisted.id}`}</option>}
      {KINDS.map(({ type, label }) => {
        const runs = items.filter((i) => i.type === type);
        return (
          runs.length > 0 && (
            <optgroup key={type} label={label}>
              {runs.map((run) => <option key={run.id} value={sourceKey(run)}>{`${run.label} (${day.format(new Date(run.createdAt))})`}</option>)}
            </optgroup>
          )
        );
      })}
    </select>
  );
}

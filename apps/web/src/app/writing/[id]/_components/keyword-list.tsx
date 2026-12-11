"use client"; // keyword tracker: each keyword of the outline with its use count; a click jumps to where it is (or should be) used

import type { KeywordKind, KeywordUsage } from "../_utils/keyword-usage";

const KIND_LABEL: Record<KeywordKind, string> = { main: "Chính", secondary: "Phụ", term: "Cụm", longTail: "Dài" };

type Props = { items: KeywordUsage[]; jump: (part: number) => void };

export function KeywordList({ items, jump }: Props) {
  if (items.length === 0) return null;
  const used = items.filter((k) => k.count > 0).length;
  return (
    <section className="card flex flex-col gap-2">
      <h2 className="font-semibold">
        Từ khóa ({used}/{items.length})
      </h2>
      <ul className="flex flex-col gap-0.5 text-sm">
        {items.map((k) => (
          <li key={`${k.kind}-${k.keyword}`}>
            <button
              type="button"
              disabled={k.part === null}
              onClick={() => k.part !== null && jump(k.part)}
              title={k.part === null ? "Chỉ dùng trong FAQ hoặc chưa gán mục" : k.count > 0 ? "Tới chỗ dùng đầu tiên" : "Tới mục được giao từ này"}
              className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left hover:bg-raised disabled:cursor-default disabled:hover:bg-transparent"
            >
              <span aria-label={k.count > 0 ? "Đã dùng" : "Chưa dùng"} className={k.count > 0 ? "text-accent" : "text-danger"}>
                {k.count > 0 ? "✓" : "✗"}
              </span>
              <span className="min-w-0 flex-1 break-words">{k.keyword}</span>
              <span className="shrink-0 text-xs text-muted">
                {KIND_LABEL[k.kind]} · {k.count}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

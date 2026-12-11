"use client"; // keyword tracker: what is still missing first, the rest folded into small tags; a click jumps to where it is used

import type { KeywordKind, KeywordUsage } from "../_utils/keyword-usage";

const KIND_LABEL: Record<KeywordKind, string> = { main: "Chính", secondary: "Phụ", term: "Cụm", longTail: "Dài" };

type Props = { items: KeywordUsage[]; jump: (part: number) => void };

function Tag({ k, jump }: { k: KeywordUsage; jump: (part: number) => void }) {
  return (
    <button
      type="button"
      disabled={k.part === null}
      onClick={() => k.part !== null && jump(k.part)}
      title={`${KIND_LABEL[k.kind]}${k.count > 0 ? ` · dùng ${k.count} lần, bấm để tới chỗ dùng đầu tiên` : k.part === null ? " · chưa dùng, chưa gán mục" : " · chưa dùng, bấm để tới mục được giao"}`}
      className={`max-w-full rounded-full border px-2 py-0.5 text-left text-xs break-words enabled:hover:bg-raised ${k.count > 0 ? "border-line text-muted" : "border-danger/40 text-danger"}`}
    >
      {k.keyword}
      {k.count > 0 && <span className="ml-1 tabular-nums opacity-70">{k.count}</span>}
    </button>
  );
}

function Fold({ label, items, jump }: { label: string; items: KeywordUsage[]; jump: (part: number) => void }) {
  if (items.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted">
        {label} ({items.length})
      </summary>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {items.map((k) => (
          <Tag key={`${k.kind}-${k.keyword}`} k={k} jump={jump} />
        ))}
      </div>
    </details>
  );
}

export function KeywordList({ items, jump }: Props) {
  if (items.length === 0) return null;
  const main = items.find((k) => k.kind === "main");
  const rest = items.filter((k) => k.kind !== "main");
  const used = items.filter((k) => k.count > 0).length;
  const missing = rest.filter((k) => k.count === 0);
  const important = missing.filter((k) => k.kind !== "longTail");
  const longTail = missing.filter((k) => k.kind === "longTail");
  return (
    <section className="card flex flex-col gap-2.5">
      <h2 className="flex items-baseline justify-between gap-2 font-semibold">
        <span>Từ khóa</span>
        <span className="text-sm font-normal text-muted tabular-nums">
          {used}/{items.length} đã dùng
        </span>
      </h2>
      <div className="progress" role="progressbar" aria-valuenow={used} aria-valuemin={0} aria-valuemax={items.length} aria-label="Từ khóa đã dùng">
        <div className="progress-fill" style={{ width: `${(used / items.length) * 100}%` }} />
      </div>
      {main && (
        <p className="flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0 break-words">
            <span className="badge badge-blue mr-1.5">Chính</span>
            {main.keyword}
          </span>
          <span className="shrink-0 text-xs text-muted tabular-nums">{main.count} lần</span>
        </p>
      )}
      {important.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-danger">Chưa dùng ({important.length})</p>
          <div className="flex flex-wrap gap-1.5">
            {important.map((k) => (
              <Tag key={`${k.kind}-${k.keyword}`} k={k} jump={jump} />
            ))}
          </div>
        </div>
      )}
      {missing.length === 0 && <p className="text-xs text-muted">Đã dùng đủ mọi từ khóa.</p>}
      <Fold label="Từ dài chưa dùng" items={longTail} jump={jump} />
      <Fold label="Đã dùng" items={rest.filter((k) => k.count > 0)} jump={jump} />
    </section>
  );
}

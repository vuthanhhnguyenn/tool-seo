"use client"; // left list of the draft's blocks (title and meta, intro, sections, FAQ); a select on small screens

export type NavId = "head" | "faq" | number;
export type NavItem = { id: NavId; label: string; words?: number; blockers: number; advice: number; indent?: boolean };

type Props = { items: NavItem[]; selected: NavId; select: (id: NavId) => void };

export function SectionNav({ items, selected, select }: Props) {
  return (
    <nav aria-label="Các phần của bài" className="min-w-0 xl:sticky xl:top-[calc(var(--article-header-h,8rem)+1rem)]">
      <label className="flex flex-col gap-1 text-sm xl:hidden">
        <span className="font-semibold">Phần đang soạn</span>
        <select className="field" value={String(selected)} onChange={(e) => select(e.target.value === "head" || e.target.value === "faq" ? e.target.value : Number(e.target.value))}>
          {items.map((item) => (
            <option key={String(item.id)} value={String(item.id)}>
              {item.label}
              {item.blockers ? ` · ${item.blockers} lỗi chặn` : ""}
            </option>
          ))}
        </select>
      </label>
      <ul className="card hidden flex-col gap-0.5 p-2 xl:flex">
        {items.map((item) => (
          <li key={String(item.id)}>
            <button
              type="button"
              aria-current={item.id === selected ? "true" : undefined}
              onClick={() => select(item.id)}
              title={`${item.label}${item.blockers ? ` · ${item.blockers} lỗi chặn` : ""}${item.advice ? ` · ${item.advice} gợi ý` : ""}`}
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-raised aria-[current=true]:bg-raised aria-[current=true]:font-semibold ${item.indent ? "pl-5" : ""}`}
            >
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.blockers > 0 && <span className="size-2 shrink-0 rounded-full bg-danger" role="img" aria-label={`${item.blockers} lỗi chặn`} />}
              {item.blockers === 0 && item.advice > 0 && <span className="size-2 shrink-0 rounded-full bg-orange" role="img" aria-label={`${item.advice} gợi ý`} />}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

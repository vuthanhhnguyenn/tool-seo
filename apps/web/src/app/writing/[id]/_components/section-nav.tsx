"use client"; // left list of the draft's blocks (title and meta, intro, sections, FAQ); a select on small screens

export type NavId = "head" | "faq" | number;
export type NavItem = { id: NavId; label: string; words?: number; blockers: number; advice: number; indent?: boolean };

type Props = { items: NavItem[]; selected: NavId; select: (id: NavId) => void };

export function SectionNav({ items, selected, select }: Props) {
  return (
    <nav aria-label="Các phần của bài" className="min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
      <label className="flex flex-col gap-1 text-sm lg:hidden">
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
      <ul className="card hidden flex-col gap-1 p-2 lg:flex">
        {items.map((item) => (
          <li key={String(item.id)}>
            <button
              type="button"
              aria-current={item.id === selected ? "true" : undefined}
              onClick={() => select(item.id)}
              className={`flex w-full flex-col gap-0.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-raised aria-[current=true]:bg-raised aria-[current=true]:font-semibold ${item.indent ? "pl-5" : ""}`}
            >
              <span className="break-words">{item.label}</span>
              <span className="flex flex-wrap items-center gap-2 text-xs font-normal text-muted">
                {item.words !== undefined && <span>{item.words.toLocaleString("vi-VN")} từ</span>}
                {item.blockers > 0 && <span className="badge badge-danger">{item.blockers} lỗi</span>}
                {item.advice > 0 && <span>{item.advice} gợi ý</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

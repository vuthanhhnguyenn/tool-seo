import type { SeoItem } from "../_utils/seo-check";

export function SeoPanel({ items }: { items: SeoItem[] }) {
  const passed = items.filter((i) => i.ok).length;
  return (
    <section className="card flex flex-col gap-2">
      <h2 className="font-semibold">
        SEO onpage ({passed}/{items.length})
      </h2>
      <ul className="flex flex-col gap-1 text-sm">
        {items.map((i) => (
          <li key={i.id} className="flex items-start gap-2">
            <span aria-label={i.ok ? "Đạt" : "Chưa đạt"} className={i.ok ? "text-accent" : "text-danger"}>
              {i.ok ? "✓" : "✗"}
            </span>
            <span className="flex-1">{i.label}</span>
            <span className="text-muted">{i.detail}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

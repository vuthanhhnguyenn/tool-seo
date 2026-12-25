import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";
import type { SeoItem } from "../_utils/seo-check";
import { seoItemTarget } from "../_utils/seo-target";
import type { NavId } from "./section-nav";

type Go = { go?: (target: NavId) => void; sections: number };

function Row({ i, go, sections }: { i: SeoItem } & Go) {
  const target = go ? seoItemTarget(i.id, sections) : null;
  return (
    <li className="flex items-start gap-2">
      <StatusBadge {...statusInfo("rule", i.ok ? "pass" : i.key ? "H" : "W")} />
      {i.missing?.length ? (
        <details className="flex-1">
          <summary className="cursor-pointer">
            {i.label} <span className="text-muted">{i.detail}</span>
          </summary>
          <div className="mt-1 flex flex-col gap-1 pl-4 text-muted">
            {i.missing.map((g) => (
              <p key={g.label}>
                <span className="font-medium text-text">{g.label}:</span> {g.items.join(", ")}
              </p>
            ))}
          </div>
        </details>
      ) : (
        <>
          {target !== null && go ? (
            <button type="button" className="flex-1 text-left hover:underline" title="Bấm để tới chỗ này trong bài" onClick={() => go(target)}>
              {i.label}
            </button>
          ) : (
            <span className="flex-1">{i.label}</span>
          )}
          <span className="text-muted">{i.detail}</span>
        </>
      )}
    </li>
  );
}

/** Onpage checks: what still fails stays in view, what passes folds away. */
export function SeoPanel({ items, go, sections = 0 }: { items: SeoItem[] } & Partial<Go>) {
  const failed = [
    { title: "Quan trọng, nên sửa hết", items: items.filter((i) => !i.ok && i.key) },
    { title: "Nên có, vừa đủ là được", items: items.filter((i) => !i.ok && !i.key) },
  ].filter((group) => group.items.length > 0);
  const passed = items.filter((i) => i.ok);
  return (
    <section className="card flex flex-col gap-2">
      <h2 className="font-semibold">
        SEO onpage ({passed.length}/{items.length})
      </h2>
      {failed.map((group) => (
        <div key={group.title} className="flex flex-col gap-1 text-sm">
          <h3 className="font-medium text-muted">{group.title}</h3>
          <ul className="flex flex-col gap-1">
            {group.items.map((i) => (
              <Row key={i.id} i={i} go={go} sections={sections} />
            ))}
          </ul>
        </div>
      ))}
      {passed.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted"><StatusBadge tone="done" label={`Đã đạt (${passed.length})`} /></summary>
          <ul className="mt-1 flex flex-col gap-1">
            {passed.map((i) => (
              <Row key={i.id} i={i} go={go} sections={sections} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { errorMessage } from "@/lib/be-client";
import { button, field, Problem } from "../../_components/ui";

const STATUSES = {
  review: "Cần duyệt",
  writing: "Đang viết",
  attention: "Cần xử lý",
  approved: "Đã duyệt",
};

type VariantRow = { key: string; label: string; href?: string; status?: string; progress?: string; error?: string; retry?: boolean };
export type BatchTopicRow = {
  id: string;
  keyword: string;
  status: keyof typeof STATUSES;
  progress?: string;
  variants: readonly VariantRow[];
};

export function BatchTopics({ topics, onRetry, actionsDisabled = false }: {
  topics: readonly BatchTopicRow[];
  onRetry: (topicId: string, variantKey: string) => Promise<void>;
  actionsDisabled?: boolean;
}) {
  const [filter, setFilter] = useState<keyof typeof STATUSES | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ topicId: string; variantKey: string; message: string }>();
  const lock = useRef(false);
  const visible = topics.filter(({ status }) => !filter || status === filter);

  async function retry(topicId: string, variantKey: string) {
    if (actionsDisabled || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await onRetry(topicId, variantKey);
    } catch (cause) {
      setError({ topicId, variantKey, message: errorMessage(cause) });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  if (topics.length === 0) return null;
  return (
    <section aria-label="Danh sách chủ đề" className="grid min-w-0 gap-3">
      <p className="text-sm text-muted">{topics.length} chủ đề · {topics.filter(topic => topic.status === "review").length} cần duyệt</p>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Lọc chủ đề
        <select className={field} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="">Tất cả</option>
          {Object.entries(STATUSES).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
        </select>
      </label>
      {visible.length === 0 && <p className="hint">Không có chủ đề phù hợp.</p>}
      <ul className="divide-y divide-line">
        {visible.map(({ id, keyword, status, progress, variants }) => (
          <li key={id} className="grid min-w-0 gap-2 py-3 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">{keyword}</h3>
              <span className="badge">{STATUSES[status]}</span>
              {progress && <span className="text-sm text-muted">{progress}</span>}
            </div>
            <ul className="grid min-w-0 gap-2">
              {variants.map((variant) => (
                <li key={variant.key} className="flex flex-wrap items-center gap-2 text-sm">
                  {variant.href ? <Link href={variant.href} className="link font-medium">{variant.label}</Link> : <span>{variant.label}</span>}
                  {variant.status && <span className="text-muted">{variant.status}</span>}
                  {variant.progress && <span className="text-muted">{variant.progress}</span>}
                  {variant.error && <span className="text-danger">{variant.error}</span>}
                  {variant.retry && <button type="button" className={button} disabled={actionsDisabled || busy}
                    onClick={() => void retry(id, variant.key)}>Thử lại — {variant.label}</button>}
                  {error?.topicId === id && error.variantKey === variant.key && <Problem message={error.message} />}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

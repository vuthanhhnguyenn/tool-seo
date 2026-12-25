"use client"; // the short list a person goes through before approving: fix, fill in, compare

import type { FindingDto } from "@seo/shared";
import { useState } from "react";
import { plainQuote, type ReviewPoint } from "../_utils/review-points";

const MARK = { fix: "bg-danger", missing: "bg-danger", check: "bg-warn" } as const;

/** Ticks are the reader's own notes, kept in this browser. */
function useChecked(articleId: number) {
  const key = `review-checked-${articleId}`;
  const [checked, setChecked] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
      return Array.isArray(saved) ? saved.filter((x) => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  const toggle = (quote: string) => {
    const next = checked.includes(quote) ? checked.filter((x) => x !== quote) : [...checked, quote];
    setChecked(next);
    try { window.localStorage.setItem(key, JSON.stringify(next)); } catch { /* Storage may be disabled. */ }
  };
  return { checked, toggle };
}

type Props = {
  articleId: number;
  points: ReviewPoint[];
  active?: FindingDto;
  navigate: (finding: FindingDto, trigger: HTMLButtonElement) => void;
  actions: (finding: FindingDto) => React.ReactNode;
  choices?: React.ReactNode;
};

export function ReviewPoints({ articleId, points, active, navigate, actions, choices }: Props) {
  const { checked, toggle } = useChecked(articleId);
  const must = points.filter((p) => p.kind !== "check");
  const checks = points.filter((p) => p.kind === "check");
  const left = checks.filter((p) => !checked.includes(p.quote ?? "")).length;

  if (points.length === 0)
    return (
      <div className="review-clear">
        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" /><path className="step-draw" pathLength={1} d="M7.5 12.5l3 3 6-6.5" />
        </svg>
        <p className="font-semibold text-text">Không có gì cần sửa</p>
        <p>Đọc lướt một lượt rồi bấm Duyệt và copy.</p>
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      {must.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Cần xử lý trước khi duyệt">
          <h3 className="review-heading">Cần xử lý trước khi duyệt<span>{must.length}</span></h3>
          <ul className="review-list">
            {must.map((point, i) => (
              <li key={`${point.finding.ruleId}-${point.quote}-${i}`} data-active={active === point.finding || undefined}>
                <button type="button" className="review-row" onClick={(e) => navigate(point.finding, e.currentTarget)}>
                  <span className={`review-dot ${MARK[point.kind]}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{point.title}</span>
                    {point.quote && <span className="mt-0.5 line-clamp-2 block text-muted">{plainQuote(point.quote)}</span>}
                  </span>
                </button>
                {active === point.finding && <div className="review-actions">{choices}{point.kind === "fix" && actions(point.finding)}</div>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {checks.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Cần xác nhận trước khi đăng">
          <h3 className="review-heading">Cần xác nhận trước khi đăng<span>{left > 0 ? `còn ${left}` : "đã kiểm hết"}</span></h3>
          <ul className="review-list">
            {checks.map((point) => {
              const quote = point.quote ?? "";
              const done = checked.includes(quote);
              return (
                <li key={quote} data-active={active === point.finding || undefined} data-done={done || undefined} className="flex flex-wrap items-start">
                  <label className="review-tick">
                    <input type="checkbox" checked={done} onChange={() => toggle(quote)} aria-label={`Đã kiểm: ${plainQuote(quote)}`} />
                  </label>
                  <button type="button" className="review-row !pl-0" onClick={(e) => navigate(point.finding, e.currentTarget)}>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{point.title}</span>
                      <span className="mt-0.5 line-clamp-2 block text-muted">{plainQuote(quote)}</span>
                    </span>
                  </button>
                  {active === point.finding && choices && <div className="review-actions basis-full">{choices}</div>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

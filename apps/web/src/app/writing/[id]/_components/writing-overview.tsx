"use client"; // overview card above the draft: onpage score, words against the plan, blockers, advice

import type { ArticleDetail } from "@seo/shared";
import { overviewMetrics } from "../_utils/overview";
import { seoCheck } from "../_utils/seo-check";
import { draftStats } from "../_utils/steps";

type Props = { detail: ArticleDetail; openChecks: () => void };

export function WritingOverview({ detail, openChecks }: Props) {
  const doc = detail.draft;
  const stats = draftStats(doc);
  if (!doc || !stats) return null;
  const sections = detail.outline?.outline.sections ?? [];
  const m = overviewMetrics({
    items: seoCheck(doc, doc.draft.focusKeyword, {
      terms: sections.map((s) => s.terms),
      longTail: detail.outline?.brief.keywordSet.longTail.map((k) => k.keyword),
      images: detail.images,
    }),
    report: detail.draftReport,
    skips: detail.skips,
    words: stats.words,
    plannedWords: sections.reduce((n, s) => n + s.targetWords, 0),
  });

  return (
    <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Tổng quan bài viết">
      <Tile label="SEO onpage" value={`${m.passed}/${m.total}`} note="mục đạt" tone={m.passed === m.total ? "ok" : "off"} />
      <Tile
        label="Số từ"
        value={m.words.toLocaleString("vi-VN")}
        note={m.plannedWords ? `dự kiến ${m.plannedWords.toLocaleString("vi-VN")}` : "chưa có dự kiến"}
        tone={m.wordsTone}
      />
      <Tile label="Lỗi chặn" value={String(m.blockers)} note={m.blockers ? "cần xử lý trước khi duyệt" : "đã xử lý hết"} tone={m.blockers ? "bad" : "ok"} action={m.blockers ? { label: "Xem ngay", run: openChecks } : undefined} />
      <Tile label="Gợi ý" value={String(m.advice)} note="không chặn duyệt" tone="neutral" />
    </section>
  );
}

const TONE = { ok: "text-emerald-700", off: "text-amber-700", bad: "text-danger", neutral: "" } as const;

function Tile({ label, value, note, tone, action }: { label: string; value: string; note: string; tone: keyof typeof TONE; action?: { label: string; run: () => void } }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-3">
      <span className="text-xs text-muted">{label}</span>
      <span className={`text-xl font-semibold tabular-nums ${TONE[tone]}`}>{value}</span>
      <span className="text-xs text-muted">{note}</span>
      {action && (
        <button type="button" className="link self-start text-xs" onClick={action.run}>
          {action.label}
        </button>
      )}
    </div>
  );
}

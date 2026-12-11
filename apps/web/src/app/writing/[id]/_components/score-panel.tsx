"use client"; // sticky "Điểm bài" column beside the draft: gauge, words against the plan, blockers, onpage list, rules

import type { FindingDto, RuleReportDto, Skip } from "@seo/shared";
import { ScoreGauge } from "../../../_components/topic-summary-ui";
import type { KeywordUsage } from "../_utils/keyword-usage";
import { onpageScore, overviewMetrics } from "../_utils/overview";
import type { SeoItem } from "../_utils/seo-check";
import { KeywordList } from "./keyword-list";
import { RulePanel } from "./rule-panel";
import { SeoPanel } from "./seo-panel";
import type { NavId } from "./section-nav";

type Props = {
  items: SeoItem[];
  report: RuleReportDto | null;
  skips: Skip[];
  words: number;
  plannedWords: number;
  keywords: KeywordUsage[];
  jump: (part: NavId) => void;
  sections: number;
  judge: () => Promise<void>;
  actions: (finding: FindingDto) => React.ReactNode;
};

export function ScorePanel({ items, report, skips, words, plannedWords, keywords, jump, sections, judge, actions }: Props) {
  const m = overviewMetrics({ items, report, skips, words, plannedWords });
  const { score, tone } = onpageScore(m.passed, m.total);
  const share = plannedWords ? Math.min(100, Math.round((words / plannedWords) * 100)) : 100;

  return (
    <aside aria-label="Điểm bài" className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">Điểm bài</h2>
        <ScoreGauge score={score} tone={tone} label="Điểm SEO onpage" />
        <p className="text-center text-xs text-muted">
          {m.passed}/{m.total} mục onpage đạt
        </p>
        <div className="flex flex-col gap-1 text-sm">
          <p className="flex justify-between gap-2">
            <span>Số từ</span>
            <span className="tabular-nums">
              {words.toLocaleString("vi-VN")}
              {plannedWords > 0 && <span className="text-muted"> / {plannedWords.toLocaleString("vi-VN")}</span>}
            </span>
          </p>
          <div className="progress" role="progressbar" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} aria-label="Số từ so với dự kiến">
            <div className="progress-fill" style={{ width: `${share}%` }} />
          </div>
        </div>
        <p className="flex justify-between gap-2 text-sm">
          <span>Lỗi chặn</span>
          <span className={`font-semibold tabular-nums ${m.blockers ? "text-danger" : "text-emerald-700"}`}>{m.blockers ? m.blockers : "Không còn"}</span>
        </p>
        <p className="flex justify-between gap-2 text-sm">
          <span>Gợi ý</span>
          <span className="tabular-nums text-muted">{m.advice}</span>
        </p>
      </section>
      <KeywordList items={keywords} jump={jump} />
      <SeoPanel items={items} go={jump} sections={sections} />
      <RulePanel report={report} judge={judge} actions={actions} skips={skips} />
    </aside>
  );
}

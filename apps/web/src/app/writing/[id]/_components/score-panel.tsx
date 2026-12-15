"use client"; // sticky "Điểm bài" column beside the draft: gauge, words against the plan, blockers, onpage list, rules

import type { FindingDto, RuleReportDto, Skip } from "@seo/shared";
import type { ComponentProps } from "react";
import type { KeywordUsage } from "../_utils/keyword-usage";
import { onpageScore, overviewMetrics } from "../_utils/overview";
import type { SeoItem } from "../_utils/seo-check";
import { KeywordList } from "./keyword-list";
import { RulePanel } from "./rule-panel";
import { SeoPanel } from "./seo-panel";
import type { NavId } from "./section-nav";

type Props = {
  controls: Pick<ComponentProps<typeof RulePanel>, "navigate" | "active" | "choices" | "navigation" | "positions">;
  items: SeoItem[];
  report: RuleReportDto | null;
  autoFixed?: ComponentProps<typeof RulePanel>["autoFixed"];
  skips: Skip[];
  words: number;
  plannedWords: number;
  keywords: KeywordUsage[];
  jump: (part: NavId) => void;
  sections: number;
  judge: () => Promise<void>;
  actions: (finding: FindingDto) => React.ReactNode;
};

export function ScorePanel({ controls, items, report, autoFixed, skips, words, plannedWords, keywords, jump, sections, judge, actions }: Props) {
  const m = overviewMetrics({ items, report, skips, words, plannedWords });
  const { score } = onpageScore(m.passed, m.total);

  return (
    <aside aria-label="Điểm bài" className="flex flex-col gap-4">
      <div className="flex flex-wrap justify-between gap-2 px-1 text-sm tabular-nums">
        <strong title={`${m.passed}/${m.total} mục đạt`}>SEO {score}/100</strong>
        <span>{words.toLocaleString("vi-VN")}{plannedWords ? ` / ${plannedWords.toLocaleString("vi-VN")}` : ""} từ</span>
      </div>
      <RulePanel {...controls} autoFixed={autoFixed} report={report} judge={judge} actions={actions} skips={skips} />
      <SeoPanel items={items} go={jump} sections={sections} />
      <KeywordList items={keywords} jump={jump} />
    </aside>
  );
}

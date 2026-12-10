import {
  effective,
  isLongTailKeyword,
  type Intent,
  type RunDetailDto,
} from "@seo/shared";
import {
  INTENT_SHARE_META,
  type IntentShareItem,
  type SummaryChecklistItem,
} from "../../../_components/topic-summary-ui";
import { clusterRows } from "./clusters";
import type { View } from "./workspace";

export type TopClusterBar = {
  id: number;
  name: string;
  keywordCount: number;
  volume: number;
  pct: number;
  intent: Intent;
};

export type ResearchOverviewMetrics = {
  scopeTitle: string;
  scopeBadge: string;
  activeClusterId: number | null;
  totalKeywords: number;
  keptKeywords: number;
  longTailCount: number;
  quickWinsCount: number;
  reviewCount: number;
  unsureCount: number;
  totalVolume: number | null;
  volumeKnownCount: number;
  clusterCount: number;
  commercialBuyerPct: number;
  intentBreakdown: IntentShareItem[];
  topClusters: TopClusterBar[];
  viabilityScore: number;
  viabilityLabel: string;
  viabilityTone: "high" | "moderate" | "low";
  checklist: SummaryChecklistItem[];
};

export function computeResearchMetrics(
  detail: RunDetailDto,
  view: View,
): ResearchOverviewMetrics {
  const activeCluster =
    typeof view === "number"
      ? (detail.clusters.find((c) => c.id === view) ?? null)
      : null;

  const keptAll = detail.keywords.filter((k) => effective(k.status) !== "drop");
  const scopedKeywords = activeCluster
    ? keptAll.filter((k) => effective(k.clusterId) === activeCluster.id)
    : keptAll;

  const totalKeywords = scopedKeywords.length;
  const keptKeywords = scopedKeywords.filter(
    (k) => effective(k.status) === "keep",
  ).length;
  const reviewCount = scopedKeywords.filter(
    (k) => effective(k.status) === "review",
  ).length;
  const unsureCount = scopedKeywords.filter(
    (k) => k.doubtful && effective(k.clusterId) !== null,
  ).length;
  const longTailCount = scopedKeywords.filter((k) =>
    isLongTailKeyword(k.text),
  ).length;
  const quickWinsCount = scopedKeywords.filter(
    (k) =>
      isLongTailKeyword(k.text) &&
      (effective(k.status) === "keep" || (k.volume ?? 0) > 0),
  ).length;

  const volumeRows = scopedKeywords.filter(
    (k) => typeof k.volume === "number" && k.volume > 0,
  );
  const volumeKnownCount = volumeRows.length;
  const totalVolume =
    volumeKnownCount > 0
      ? volumeRows.reduce((sum, k) => sum + (k.volume ?? 0), 0)
      : null;

  // Intent breakdown across clusters (or active cluster)
  const intentCounts: Record<Intent, number> = {
    informational: 0,
    commercial: 0,
    transactional: 0,
    navigational: 0,
  };
  let intentTotal = 0;
  const targetClusters = activeCluster ? [activeCluster] : detail.clusters;
  for (const c of targetClusters) {
    const it = effective(c.intent);
    if (!it) continue;
    const weight = keptAll.filter((k) => effective(k.clusterId) === c.id).length || 1;
    intentCounts[it] += weight;
    intentTotal += weight;
  }
  const intentBreakdown: IntentShareItem[] = (
    ["informational", "commercial", "transactional", "navigational"] as Intent[]
  ).map((intent) => {
    const count = intentCounts[intent];
    const pct = intentTotal > 0 ? Math.round((count / intentTotal) * 100) : 0;
    return {
      intent,
      label: INTENT_SHARE_META[intent].label,
      count,
      pct,
      color: INTENT_SHARE_META[intent].color,
    };
  });
  const commercialBuyerPct =
    intentTotal > 0
      ? Math.round(
          ((intentCounts.commercial + intentCounts.transactional) /
            intentTotal) *
            100,
        )
      : 0;

  // Top clusters horizontal bar chart
  const rows = clusterRows(detail);
  const maxMetric = Math.max(
    1,
    ...rows.map((r) => (r.volume && r.volume > 0 ? r.volume : r.members.length)),
  );
  const topClusters: TopClusterBar[] = rows.slice(0, 5).map((r) => {
    const vol = r.volume ?? 0;
    const basis = vol > 0 ? vol : r.members.length;
    return {
      id: r.cluster.id,
      name: effective(r.cluster.name),
      keywordCount: r.members.length,
      volume: vol,
      pct: Math.min(100, Math.max(6, Math.round((basis / maxMetric) * 100))),
      intent: effective(r.cluster.intent) ?? "informational",
    };
  });

  // Transparent Opportunity / Readiness Score (0-100)
  const volumeScore =
    totalVolume !== null
      ? totalVolume >= 5000
        ? 30
        : totalVolume >= 1000
          ? 24
          : 16
      : Math.min(18, Math.round(totalKeywords / 3));
  const cleanRatio =
    totalKeywords > 0
      ? Math.max(0, (totalKeywords - reviewCount - unsureCount) / totalKeywords)
      : 0;
  const cleanScore = Math.round(cleanRatio * 28);
  const intentScore = Math.min(22, Math.round(commercialBuyerPct * 0.25) + 6);
  const quickWinScore = Math.min(20, quickWinsCount * 2 + (longTailCount > 0 ? 4 : 0));

  const viabilityScore = Math.min(
    98,
    Math.max(15, volumeScore + cleanScore + intentScore + quickWinScore),
  );
  const viabilityTone: "high" | "moderate" | "low" =
    viabilityScore >= 70 ? "high" : viabilityScore >= 45 ? "moderate" : "low";
  const viabilityLabel =
    viabilityTone === "high"
      ? "Tiềm năng cao"
      : viabilityTone === "moderate"
        ? "Tiềm năng khá"
        : "Cần rà soát thêm";

  const checklist: SummaryChecklistItem[] = [
    totalVolume !== null
      ? {
          tone: totalVolume >= 500 ? "good" : "warn",
          text: `Tổng lượng tìm: ${totalVolume.toLocaleString("vi-VN")}/tháng (${volumeKnownCount}/${totalKeywords} từ có số liệu)`,
        }
      : {
          tone: totalKeywords >= 10 ? "good" : "warn",
          text: `${totalKeywords} từ khóa giữ lại · nhập CSV Keyword Planner để gắn thêm volume`,
        },
    {
      tone: quickWinsCount > 0 ? "good" : "warn",
      text: `${quickWinsCount} từ khóa Quick Wins (${longTailCount} từ Long-tail trong phạm vi)`,
    },
    {
      tone: commercialBuyerPct >= 20 ? "good" : "warn",
      text: `${commercialBuyerPct}% ý định thương mại & mua hàng (Commercial + Transactional)`,
    },
    {
      tone: reviewCount === 0 && unsureCount === 0 ? "good" : "warn",
      text:
        reviewCount === 0 && unsureCount === 0
          ? `Bộ từ khóa đã sạch, sẵn sàng chuyển sang Nghiên cứu đối thủ`
          : `Còn ${reviewCount} từ cần duyệt · ${unsureCount} từ AI chưa chắc`,
    },
  ];

  return {
    scopeTitle: activeCluster
      ? effective(activeCluster.name)
      : detail.run.seeds.join(", "),
    scopeBadge: activeCluster ? "Topic Cluster" : "Toàn lượt nghiên cứu",
    activeClusterId: activeCluster?.id ?? null,
    totalKeywords,
    keptKeywords,
    longTailCount,
    quickWinsCount,
    reviewCount,
    unsureCount,
    totalVolume,
    volumeKnownCount,
    clusterCount: detail.clusters.length,
    commercialBuyerPct,
    intentBreakdown,
    topClusters,
    viabilityScore,
    viabilityLabel,
    viabilityTone,
    checklist,
  };
}

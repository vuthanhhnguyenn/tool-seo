import {
  effective,
  isLongTailKeyword,
  type CompetitorWorkspace,
  type Intent,
  type KeywordCandidateDto,
  type PageKind,
} from "@seo/shared";

export type IntentShare = {
  intent: Intent;
  label: string;
  count: number;
  pct: number;
  color: string;
};

export type ChecklistItem = {
  tone: "good" | "warn";
  text: string;
};

export type CompetitorOverviewMetrics = {
  totalKeywords: number;
  longTailCount: number;
  quickWinsCount: number;
  recommendedCount: number;
  totalVolume: number | null;
  volumeKnownCount: number;
  serpDifficulty: number;
  serpDifficultyLabel: string;
  viabilityScore: number;
  viabilityLabel: string;
  viabilityTone: "high" | "moderate" | "low";
  intentBreakdown: IntentShare[];
  commercialBuyerPct: number;
  pageDistribution: { kind: PageKind; label: string; count: number; pct: number }[];
  wordCountStats: {
    sampleCount: number;
    min: number;
    median: number;
    max: number;
    recommended: number;
  } | null;
  domainContentOverview: {
    domainCount: number;
    totalSitemapUrls: number;
    crawledPages: number;
    avgHeadingsPerPage: number | null;
    recent90DaysCount: number;
    lastmodKnownCount: number;
    buckets: { blog: number; product: number; category: number; other: number };
    coverage: { missing: number; partial: number; covered: number; total: number };
  };
  checklist: ChecklistItem[];
};

const INTENT_META: Record<Intent, { label: string; color: string }> = {
  informational: { label: "Info", color: "var(--accent)" },
  commercial: { label: "Comm", color: "color-mix(in srgb, var(--accent) 55%, var(--surface))" },
  transactional: { label: "Trans", color: "var(--text)" },
  navigational: { label: "Nav", color: "var(--muted)" },
};

const PAGE_KIND_SHORT: Record<PageKind, string> = {
  product: "Trang sản phẩm",
  category: "Danh mục / Listing",
  marketplace: "Sàn TMĐT",
  news_blog: "Tin tức / Blog",
  forum_ugc: "Diễn đàn / UGC",
  corporate_home: "Trang chủ DN",
  irrelevant: "Không liên quan",
  unknown: "Chưa xác định",
};

export function extractCandidateVolume(c: KeywordCandidateDto): number | null {
  const m = c.metrics.find(
    (x) =>
      x.name === "search_volume" &&
      typeof x.value === "number" &&
      Number.isFinite(x.value) &&
      x.value > 0,
  );
  return m ? Math.round(m.value as number) : null;
}

export function isQuickWinCandidate(c: KeywordCandidateDto): boolean {
  const kw = effective(c.keyword);
  const longTail = isLongTailKeyword(kw);
  if (c.consensus?.label === "nen_viet" && longTail) return true;
  if (
    c.consensus &&
    c.consensus.score !== null &&
    c.consensus.score >= 75 &&
    longTail
  )
    return true;
  return false;
}

export function computeOverviewMetrics(
  workspace: CompetitorWorkspace,
  candidates: KeywordCandidateDto[],
): CompetitorOverviewMetrics {
  const totalKeywords = candidates.length;
  const longTailCount = candidates.filter((c) =>
    isLongTailKeyword(effective(c.keyword)),
  ).length;
  const recommendedCount = candidates.filter(
    (c) => c.consensus?.label === "nen_viet",
  ).length;
  const quickWinsCount = candidates.filter(isQuickWinCandidate).length;

  // 1. Real Search Volume from free KeywordTool / Keyword Planner / DataForSEO / manual
  const volumes: number[] = [];
  const seenKw = new Set<string>();
  for (const c of candidates) {
    const v = extractCandidateVolume(c);
    if (v !== null && !seenKw.has(c.normalizedKey)) {
      seenKw.add(c.normalizedKey);
      volumes.push(v);
    }
  }
  for (const dk of workspace.domainKeywords) {
    const key = dk.keyword.trim().toLowerCase();
    if (dk.searchVolume && dk.searchVolume > 0 && !seenKw.has(key)) {
      seenKw.add(key);
      volumes.push(dk.searchVolume);
    }
  }
  const volumeKnownCount = volumes.length;
  const totalVolume =
    volumeKnownCount > 0 ? volumes.reduce((sum, v) => sum + v, 0) : null;

  // 2. Page type distribution
  const kindCounts = new Map<PageKind, number>();
  const totalClassified = workspace.classifications.length;
  for (const cls of workspace.classifications) {
    const k = effective(cls.kind);
    kindCounts.set(k, (kindCounts.get(k) ?? 0) + 1);
  }
  const pageDistribution = (Object.keys(PAGE_KIND_SHORT) as PageKind[])
    .map((kind) => {
      const count = kindCounts.get(kind) ?? 0;
      const pct =
        totalClassified > 0 ? Math.round((count / totalClassified) * 100) : 0;
      return { kind, label: PAGE_KIND_SHORT[kind], count, pct };
    })
    .filter((d) => d.count > 0)
    .sort((a, b) => b.count - a.count);

  // 3. Word count benchmark from crawled pages
  const wordCounts = workspace.pages
    .map((p) => p.wordCount)
    .filter((w): w is number => typeof w === "number" && w >= 80)
    .sort((a, b) => a - b);
  let wordCountStats: CompetitorOverviewMetrics["wordCountStats"] = null;
  if (wordCounts.length > 0) {
    const mid = Math.floor(wordCounts.length / 2);
    const median =
      wordCounts.length % 2 === 1
        ? wordCounts[mid]
        : Math.round((wordCounts[mid - 1] + wordCounts[mid]) / 2);
    const recommended = Math.min(
      3000,
      Math.max(800, Math.round((median * 1.15) / 50) * 50),
    );
    wordCountStats = {
      sampleCount: wordCounts.length,
      min: wordCounts[0],
      median,
      max: wordCounts[wordCounts.length - 1],
      recommended,
    };
  }

  // 4. Intent breakdown (prefer candidates if available, else classifications)
  const intentCounts: Record<Intent, number> = {
    informational: 0,
    commercial: 0,
    transactional: 0,
    navigational: 0,
  };
  let intentTotal = 0;
  for (const c of candidates) {
    const it = effective(c.intent) ?? c.intentHint;
    if (it) {
      intentCounts[it] += 1;
      intentTotal += 1;
    }
  }
  if (intentTotal === 0) {
    for (const cls of workspace.classifications) {
      const it = effective(cls.intent);
      if (it) {
        intentCounts[it] += 1;
        intentTotal += 1;
      }
    }
  }
  const intentBreakdown: IntentShare[] = (
    ["informational", "commercial", "transactional", "navigational"] as Intent[]
  ).map((intent) => {
    const count = intentCounts[intent];
    const pct = intentTotal > 0 ? Math.round((count / intentTotal) * 100) : 0;
    return {
      intent,
      label: INTENT_META[intent].label,
      count,
      pct,
      color: INTENT_META[intent].color,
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

  // 5. Transparent SERP Difficulty (0-100) estimated strictly from crawled SERP signals
  const marketplaceCount = kindCounts.get("marketplace") ?? 0;
  const corpCount = kindCounts.get("corporate_home") ?? 0;
  const marketplaceRatio =
    totalClassified > 0 ? marketplaceCount / totalClassified : 0;
  const corpRatio = totalClassified > 0 ? corpCount / totalClassified : 0;
  const depthFactor = wordCountStats
    ? Math.min(30, Math.round((wordCountStats.median / 2500) * 30))
    : 12;
  const serpDifficulty = Math.min(
    95,
    Math.max(
      15,
      Math.round(
        22 +
          marketplaceRatio * 42 +
          corpRatio * 18 +
          depthFactor -
          Math.min(12, quickWinsCount * 2),
      ),
    ),
  );
  const serpDifficultyLabel =
    serpDifficulty <= 35
      ? "Dễ cạnh tranh"
      : serpDifficulty <= 65
        ? "Cạnh tranh vừa"
        : "Cạnh tranh cao";

  // 6. Composite Topic Viability Score (0-100) — transparent formula
  const easeScore = 100 - serpDifficulty; // 5..85
  const quickWinScore = Math.min(25, quickWinsCount * 4 + (longTailCount > 0 ? 5 : 0));
  const intentScore = Math.min(20, Math.round(commercialBuyerPct * 0.25) + 5);
  const demandBonus =
    totalVolume !== null
      ? Math.min(15, totalVolume >= 3000 ? 15 : totalVolume >= 500 ? 11 : 7)
      : Math.min(12, Math.round(totalKeywords / 4));

  const viabilityScore = Math.min(
    98,
    Math.max(
      15,
      Math.round(easeScore * 0.45 + quickWinScore + intentScore + demandBonus),
    ),
  );
  const viabilityTone: "high" | "moderate" | "low" =
    viabilityScore >= 70 ? "high" : viabilityScore >= 45 ? "moderate" : "low";
  const viabilityLabel =
    viabilityTone === "high"
      ? "Cơ hội cao"
      : viabilityTone === "moderate"
        ? "Cơ hội khả quan"
        : "Cạnh tranh cao";

  // 7. 4 concise checklist insights (AIKTP style)
  const checklist: ChecklistItem[] = [
    totalVolume !== null
      ? {
          tone: totalVolume >= 500 ? "good" : "warn",
          text: `Tổng lượng tìm ghi nhận: ${totalVolume.toLocaleString("vi-VN")}/tháng (${volumeKnownCount} từ có dữ liệu)`,
        }
      : {
          tone: totalKeywords >= 10 ? "good" : "warn",
          text: `Đã trích xuất ${totalKeywords} từ khóa ứng viên từ ${workspace.pages.length} trang đối thủ`,
        },
    {
      tone: quickWinsCount > 0 ? "good" : "warn",
      text:
        quickWinsCount > 0
          ? `${quickWinsCount} từ khóa Quick Wins (Long-tail + AI chấm Nên viết)`
          : `${longTailCount} từ khóa Long-tail (chạy Đánh giá đa AI để lọc Quick Wins)`,
    },
    {
      tone: commercialBuyerPct >= 20 ? "good" : "warn",
      text: `${commercialBuyerPct}% ý định thương mại & mua hàng (Commercial + Transactional)`,
    },
    {
      tone: serpDifficulty <= 60 ? "good" : "warn",
      text: `Độ khó SERP ước tính: ${serpDifficulty}/100 (${serpDifficultyLabel})`,
    },
  ];

  // 6. Free Domain Content Overview from real sitemap + crawled pages + Hupuna coverage
  const domains = workspace.domains ?? [];
  const totalSitemapUrls = domains.reduce(
    (sum, d) => sum + (d.totalSitemapUrls ?? 0),
    0,
  );
  const crawledPages = workspace.pages.filter(
    (p) => Boolean(p.fetchedAt) && !p.crawlError,
  );
  const crawledPageIds = new Set(crawledPages.map((p) => p.id));
  const headingCountOnCrawled = workspace.sections.filter(
    (s) => crawledPageIds.has(s.pageId) && (s.tag === "h2" || s.tag === "h3"),
  ).length;
  const avgHeadingsPerPage =
    crawledPages.length > 0
      ? Math.round((headingCountOnCrawled / crawledPages.length) * 10) / 10
      : null;

  const buckets = { blog: 0, product: 0, category: 0, other: 0 };
  let lastmodKnownCount = 0;
  let recent90DaysCount = 0;
  const nowMs = Date.now();
  const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;
  for (const p of workspace.pages) {
    const b =
      p.sitemapBucket ??
      (p.pageType === "blog" ||
      p.pageType === "product" ||
      p.pageType === "category"
        ? p.pageType
        : "other");
    if (b === "blog") buckets.blog += 1;
    else if (b === "product") buckets.product += 1;
    else if (b === "category") buckets.category += 1;
    else buckets.other += 1;

    if (p.lastmod) {
      const ts = Date.parse(p.lastmod);
      if (!Number.isNaN(ts)) {
        lastmodKnownCount += 1;
        if (nowMs - ts >= 0 && nowMs - ts <= ninetyDaysMs) {
          recent90DaysCount += 1;
        }
      }
    }
  }

  const coverage = { missing: 0, partial: 0, covered: 0, total: 0 };
  for (const c of candidates) {
    if (!c.hupunaCoverage) continue;
    coverage.total += 1;
    const st =
      c.hupunaCoverage.status ??
      (c.hupunaCoverage.covered ? "covered" : "missing");
    if (st === "covered") coverage.covered += 1;
    else if (st === "partial") coverage.partial += 1;
    else coverage.missing += 1;
  }

  const domainContentOverview = {
    domainCount: domains.length,
    totalSitemapUrls,
    crawledPages: crawledPages.length,
    avgHeadingsPerPage,
    recent90DaysCount,
    lastmodKnownCount,
    buckets,
    coverage,
  };

  return {
    totalKeywords,
    longTailCount,
    quickWinsCount,
    recommendedCount,
    totalVolume,
    volumeKnownCount,
    serpDifficulty,
    serpDifficultyLabel,
    viabilityScore,
    viabilityLabel,
    viabilityTone,
    intentBreakdown,
    commercialBuyerPct,
    pageDistribution,
    wordCountStats,
    domainContentOverview,
    checklist,
  };
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Xuất danh sách từ khóa đề xuất sang CSV (UTF-8 BOM mở tiếng Việt chuẩn trên Excel). */
export function buildCandidatesCsv(candidates: KeywordCandidateDto[]): string {
  const header = [
    "Từ khóa",
    "Loại độ dài",
    "Lượng tìm/tháng",
    "Ý định (Intent)",
    "Loại nội dung",
    "Điểm AI",
    "Nhãn AI",
    "Quyết định",
    "Số nguồn chứng minh",
  ];
  const rows = candidates.map((c) => {
    const kw = effective(c.keyword);
    const vol = extractCandidateVolume(c);
    return [
      kw,
      isLongTailKeyword(kw) ? "Long-tail" : "Ngắn",
      vol ?? "",
      effective(c.intent) ?? c.intentHint ?? "",
      effective(c.contentType) ?? "",
      c.consensus?.score ?? "",
      c.consensus?.label ?? "",
      effective(c.decision),
      c.evidence.length,
    ]
      .map(csvCell)
      .join(",");
  });
  return "\uFEFF" + [header.map(csvCell).join(","), ...rows].join("\r\n");
}

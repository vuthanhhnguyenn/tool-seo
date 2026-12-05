// Transparent, explainable multi-AI consensus & priority scoring.
import type {
  CandidateEvidence,
  Consensus,
  ConsensusState,
  ContentType,
  FitLevel,
  Intent,
  RecommendationLabel,
  ReviewVerdict,
} from '@seo/shared';

export type ReviewInput = {
  provider: string;
  model: string;
  verdict: ReviewVerdict;
  productFit: FitLevel;
  businessFit: FitLevel;
  intent: Intent;
  contentType: ContentType;
  reason: string;
  evidenceIds: string[];
};

const FIT_WEIGHT: Record<FitLevel, number> = {
  high: 1,
  medium: 0.65,
  low: 0.25,
  none: 0,
};

function modeOf<T extends string>(values: T[]): T | null {
  if (values.length === 0) return null;
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return sorted[0][0];
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

export function computeConsensus(params: {
  reviews: ReviewInput[];
  evidence: CandidateEvidence[];
  reviewersTotal: number;
  now?: string;
}): Consensus {
  const { reviews, evidence, reviewersTotal } = params;
  const computedAt = params.now ?? new Date().toISOString();
  const explanation: string[] = [];

  const votes = {
    fit: reviews.filter((r) => r.verdict === 'fit').length,
    not_fit: reviews.filter((r) => r.verdict === 'not_fit').length,
    unsure: reviews.filter((r) => r.verdict === 'unsure').length,
  };

  // Evidence strength (only verifiable URLs/sources)
  const uniqueUrls = new Set(evidence.map((e) => e.url).filter(Boolean)).size;
  const hasDataForSeo = evidence.some((e) => e.source === 'dataforseo');
  const hasPageHeadingOrTitle = evidence.some((e) =>
    ['page_title', 'page_h1', 'page_h2', 'page_h3', 'serp_title'].includes(
      e.source,
    ),
  );
  const noEvidence = evidence.length === 0;
  const weakEvidence = noEvidence || uniqueUrls === 0;

  let evidenceFactor = 0;
  if (noEvidence) {
    evidenceFactor = 0;
    explanation.push(
      'Không có bằng chứng nguồn; không thể kết luận "Nên viết" như kết luận chắc chắn.',
    );
  } else if (uniqueUrls === 0) {
    evidenceFactor = 0.25;
    explanation.push(
      'Bằng chứng yếu (chưa có URL đối thủ hoặc dữ liệu DataForSEO đi kèm).',
    );
  } else {
    evidenceFactor = Math.min(
      1,
      0.35 +
        Math.min(uniqueUrls, 3) * 0.18 +
        (hasDataForSeo ? 0.15 : 0) +
        (hasPageHeadingOrTitle ? 0.1 : 0),
    );
    explanation.push(
      `Có ${evidence.length} bằng chứng từ ${uniqueUrls} URL nguồn.`,
    );
  }

  if (reviews.length === 0) {
    explanation.push('Chưa có AI reviewer nào đánh giá thành công.');
    return {
      state: 'none',
      label: null,
      needsReview: true,
      score: null,
      reviewersOk: 0,
      reviewersTotal,
      votes,
      intent: null,
      contentType: null,
      factors: {
        productFit: 0,
        businessFit: 0,
        intentFit: 0,
        evidence: round2(evidenceFactor),
        agreement: 0,
      },
      explanation,
      computedAt,
    };
  }

  const n = reviews.length;
  const avgProductFit =
    reviews.reduce((s, r) => s + FIT_WEIGHT[r.productFit], 0) / n;
  const avgBusinessFit =
    reviews.reduce((s, r) => s + FIT_WEIGHT[r.businessFit], 0) / n;

  const majorityIntent = modeOf(reviews.map((r) => r.intent));
  const majorityContentType = modeOf(reviews.map((r) => r.contentType));
  const intentMatches = reviews.filter(
    (r) => r.intent === majorityIntent,
  ).length;
  const intentFactor =
    majorityContentType === 'none'
      ? 0.1
      : majorityIntent === 'navigational'
        ? 0.45
        : (intentMatches / n) * 0.9 + 0.1;

  // Consensus state
  let state: ConsensusState;
  let agreementFactor: number;
  const hasFitConflict = votes.fit > 0 && votes.not_fit > 0;

  if (n === 1) {
    state = 'single';
    agreementFactor = 0.4;
    explanation.push(
      `Chỉ có 1/${Math.max(reviewersTotal, 1)} AI đánh giá thành công (kết quả partial, thiếu đồng thuận đa AI).`,
    );
  } else if (votes.fit === n || votes.not_fit === n || votes.unsure === n) {
    state = 'consensus';
    agreementFactor = 1;
    explanation.push(`Đồng thuận hoàn toàn (${n}/${n} AI cùng kết luận).`);
  } else if (
    votes.fit > n / 2 ||
    votes.not_fit > n / 2 ||
    votes.unsure > n / 2
  ) {
    state = hasFitConflict ? 'majority' : 'majority';
    agreementFactor = hasFitConflict ? 0.55 : 0.75;
    explanation.push(
      `Đa số đồng thuận (${votes.fit} phù hợp, ${votes.not_fit} không phù hợp, ${votes.unsure} chưa chắc).`,
    );
  } else {
    state = 'disagreement';
    agreementFactor = 0.25;
    explanation.push(
      `Các AI bất đồng (${votes.fit} phù hợp, ${votes.not_fit} không phù hợp, ${votes.unsure} chưa chắc).`,
    );
  }

  const rawScore =
    100 *
    (0.35 * avgProductFit +
      0.2 * avgBusinessFit +
      0.15 * intentFactor +
      0.15 * evidenceFactor +
      0.15 * agreementFactor);
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  let label: RecommendationLabel;
  let needsReview = false;

  if (
    votes.not_fit > votes.fit &&
    votes.not_fit >= votes.unsure &&
    votes.not_fit > 0
  ) {
    label = 'loai';
    if (state === 'single' || hasFitConflict || state === 'disagreement') {
      needsReview = true;
    }
  } else if (
    votes.fit > votes.not_fit &&
    votes.fit > votes.unsure &&
    score >= 65 &&
    !noEvidence &&
    !weakEvidence &&
    state !== 'single' &&
    state !== 'disagreement' &&
    !hasFitConflict
  ) {
    label = 'nen_viet';
    needsReview = false;
  } else {
    label = 'can_nhac';
    needsReview = true;
  }

  if (
    noEvidence ||
    weakEvidence ||
    state === 'single' ||
    state === 'disagreement' ||
    hasFitConflict
  ) {
    needsReview = true;
  }
  if (noEvidence && label === 'nen_viet') {
    label = 'can_nhac';
  }
  if (needsReview) {
    explanation.push('Đánh dấu "Cần người duyệt" trước khi chốt viết bài.');
  }

  return {
    state,
    label,
    needsReview,
    score,
    reviewersOk: n,
    reviewersTotal,
    votes,
    intent: majorityIntent,
    contentType: majorityContentType,
    factors: {
      productFit: round2(avgProductFit),
      businessFit: round2(avgBusinessFit),
      intentFit: round2(intentFactor),
      evidence: round2(evidenceFactor),
      agreement: round2(agreementFactor),
    },
    explanation,
    computedAt,
  };
}

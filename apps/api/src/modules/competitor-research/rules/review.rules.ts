// Rules for independent multi-AI keyword candidate reviews (spec rules §7 G-01, G-04, G-09, G-14, CO-07, CO-08).
import type { RuleConfig } from '../../../core/rules/config/rule-config';
import type { Finding, Level, Rule } from '../../../core/rules/engine/types';
import {
  cleanCandidatePhrase,
  detectConflictingBoxSubtype,
  extractDomainBrandSlugs,
  isThirdPartyBrandPhrase,
  normalizeCandidateKey,
} from '../candidate-extractor';
import { detectUnrequestedLocation } from '../vn-location';
import { reasonProblem } from './classify.rules';

export type ReviewRuleItem = {
  candidateId: number;
  verdict: string;
  reason: string;
  evidenceIds: string[];
};

export type ReviewBatchRuleInput = {
  seedKeyword?: string;
  secondaryKeywords?: string[];
  competitorDomains?: string[];
  candidates: {
    id: number;
    keyword?: string;
    hasMetrics: boolean;
    evidenceIds: string[];
  }[];
  items: ReviewRuleItem[];
};

const FABRICATED_METRIC_RE =
  /\b(organic traffic|backlink|keyword difficulty|kd\s*\d+|search volume\s*\d+|lượt tìm\s*\d+|giá\s*\d[\d.,]*\s*(đ|vnđ|vnd|k))\b/i;

const rule = (
  id: string,
  level: Level,
  check: (
    i: ReviewBatchRuleInput,
    cfg: RuleConfig,
  ) => { quote: string; message: string }[],
): Rule<ReviewBatchRuleInput> => ({
  id,
  level,
  enforce: ['C'],
  check: (i, cfg): Finding[] =>
    check(i, cfg).map((f) => ({ ruleId: id, level, ...f })),
});

export const reviewRules: Rule<ReviewBatchRuleInput>[] = [
  rule('G-01', 'H', (i) => {
    const byId = new Map(i.candidates.map((c) => [c.id, c]));
    return i.items.flatMap((item) => {
      const cand = byId.get(item.candidateId);
      if (!cand) return [];
      if (!cand.hasMetrics && FABRICATED_METRIC_RE.test(item.reason)) {
        return [
          {
            quote: String(item.candidateId),
            message:
              'Không được bịa số liệu SEO (volume/traffic/backlink/KD/giá) không có trong dữ liệu',
          },
        ];
      }
      return [];
    });
  }),
  rule('G-04', 'B', (i) =>
    i.items.flatMap((item) => {
      const msg = reasonProblem(item.reason);
      return msg ? [{ quote: String(item.candidateId), message: msg }] : [];
    }),
  ),
  rule('G-09', 'B', (i, cfg) => {
    const byId = new Map(i.candidates.map((c) => [c.id, c]));
    const seedKey = normalizeCandidateKey(i.seedKeyword ?? '');
    const brandSlugs = extractDomainBrandSlugs(
      i.competitorDomains ?? [],
      seedKey,
    );
    const configuredBrandKeys = cfg.competitors
      .map((b) => normalizeCandidateKey(b))
      .filter((b) => b.length >= 3);

    return i.items.flatMap((item) => {
      if (item.verdict !== 'fit') return [];
      const cand = byId.get(item.candidateId);
      if (!cand?.keyword) return [];
      const cleaned = cleanCandidatePhrase(cand.keyword, false);
      const key = normalizeCandidateKey(cleaned);
      if (
        !isThirdPartyBrandPhrase(
          cleaned,
          key,
          brandSlugs,
          configuredBrandKeys,
          seedKey,
        )
      ) {
        return [];
      }
      return [
        {
          quote: String(item.candidateId),
          message:
            'Từ khóa chứa tên thương hiệu/domain đối thủ hoặc mã SKU riêng, phải loại thay vì duyệt',
        },
      ];
    });
  }),
  rule('G-14', 'B', (i) => {
    const byId = new Map(i.candidates.map((c) => [c.id, c]));
    const seen = new Set<number>();
    return i.items.flatMap((item) => {
      const findings: { quote: string; message: string }[] = [];
      const cand = byId.get(item.candidateId);
      if (!cand) {
        findings.push({
          quote: String(item.candidateId),
          message: 'candidateId lạ không thuộc lô đầu vào',
        });
      } else if (seen.has(item.candidateId)) {
        findings.push({
          quote: String(item.candidateId),
          message: 'candidateId bị lặp',
        });
      } else {
        const allowedEv = new Set(cand.evidenceIds);
        const badEv = item.evidenceIds.filter((ev) => !allowedEv.has(ev));
        if (badEv.length > 0) {
          findings.push({
            quote: String(item.candidateId),
            message: `Bịa evidenceId không tồn tại: ${badEv.join(', ')}`,
          });
        }
      }
      seen.add(item.candidateId);
      return findings;
    });
  }),
  rule('CO-07', 'B', (i) => {
    const byId = new Map(i.candidates.map((c) => [c.id, c]));
    return i.items.flatMap((item) => {
      if (item.verdict !== 'fit') return [];
      const cand = byId.get(item.candidateId);
      if (!cand?.keyword) return [];
      const loc = detectUnrequestedLocation(
        cand.keyword,
        i.seedKeyword ?? '',
        i.secondaryKeywords ?? [],
      );
      if (!loc) return [];
      return [
        {
          quote: String(item.candidateId),
          message: `Từ khóa gắn địa điểm cục bộ ("${loc}") không có trong từ khóa gốc, phải loại thay vì duyệt`,
        },
      ];
    });
  }),
  rule('CO-08', 'B', (i) => {
    const byId = new Map(i.candidates.map((c) => [c.id, c]));
    return i.items.flatMap((item) => {
      if (item.verdict !== 'fit') return [];
      const cand = byId.get(item.candidateId);
      if (!cand?.keyword) return [];
      const conflict = detectConflictingBoxSubtype(
        cand.keyword,
        i.seedKeyword ?? '',
        i.secondaryKeywords ?? [],
      );
      if (!conflict) return [];
      return [
        {
          quote: String(item.candidateId),
          message: `Từ khóa thuộc dòng sản phẩm khác ("${conflict}") không khớp từ khóa gốc, phải loại thay vì duyệt`,
        },
      ];
    });
  }),
];

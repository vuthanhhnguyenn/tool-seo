// Rules for independent multi-AI keyword candidate reviews (spec rules §7 G-01, G-04, G-14, CO-07).
import type { Finding, Level, Rule } from '../../../core/rules/engine/types';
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
  check: (i: ReviewBatchRuleInput) => { quote: string; message: string }[],
): Rule<ReviewBatchRuleInput> => ({
  id,
  level,
  enforce: ['C'],
  check: (i): Finding[] => check(i).map((f) => ({ ruleId: id, level, ...f })),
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
];

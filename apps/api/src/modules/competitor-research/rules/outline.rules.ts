// Rules for the multi-option Reference Outline:
// Reuses core writer outlineRules (OL-01, OL-03, OL-04, OL-12, OL-13, OL-15, OL-17, OL-19)
// directly alongside competitor-specific rules (CO-01, CO-05, CO-06, OL-02, OL-11, G-01).
import type { ReferenceOutlineOption } from '@seo/shared';
import type { RuleConfig } from '../../../core/rules/config/rule-config';
import type { Finding, Level, Rule } from '../../../core/rules/engine/types';
import { outlineRules as coreOutlineRules } from '../../../core/rules/outline/outline.rules';
import type { Outline } from '../../../core/rules/outline/outline.type';
import { deaccent } from '../../../core/rules/text/deaccent';
import { extractDomainBrandSlugs } from '../candidate-extractor';

export type ReferenceOutlineRuleInput = {
  seedKeyword: string;
  crawledPageCount: number;
  allowedCandidateIds: Set<number>;
  allowedUrls: Set<string>;
  competitorDomains?: string[];
  options: ReferenceOutlineOption[];
};

const CORE_WRITER_RULE_IDS = new Set([
  'OL-01',
  'OL-03',
  'OL-04',
  'OL-12',
  'OL-13',
  'OL-15',
  'OL-17',
  'OL-19',
]);

const EMOJI_OR_ARROW_RE =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}→←↑↓⇒⇐➤►▪•★☆✔✓✗✘]/u;

const GENERIC_ENDING_RE = /^(ket luan|tong ket|loi ket|tam ket)\b/;

const FABRICATED_CLAIM_RE =
  /\b(giá chỉ\s*\d|miễn phí giao hàng toàn quốc|bảo hành\s*\d+\s*năm|đạt chuẩn iso\s*\d+)\b/i;

function isAllCaps(text: string): boolean {
  const letters = text.replace(/[^\p{L}]/gu, '');
  return letters.length >= 6 && letters === letters.toUpperCase();
}

function toCoreOutline(
  opt: ReferenceOutlineOption,
  seedKeyword: string,
): Outline {
  const titles = [
    opt.titleOptions[0] ?? '',
    opt.titleOptions[1] ?? '',
    opt.titleOptions[2] ?? '',
  ] as [string, string, string];
  return {
    titles,
    meta: opt.metaDescription ?? '',
    slug: opt.slug ?? '',
    focusKeyword: seedKeyword,
    sections: opt.sections.map((s) => ({
      heading: s.heading,
      level: s.tag === 'h2' ? 2 : 3,
      goal: s.reason,
      secondary: s.candidateIds.map((id) => `kw#${id}`),
      sourceIds: s.evidenceUrls,
      targetWords: 200,
    })),
    faq: [],
  };
}

const rule = (
  id: string,
  level: Level,
  check: (
    i: ReferenceOutlineRuleInput,
    cfg: RuleConfig,
  ) => { quote?: string; message: string }[],
): Rule<ReferenceOutlineRuleInput> => ({
  id,
  level,
  enforce: ['C'],
  check: (i, cfg): Finding[] =>
    check(i, cfg).map((f) => ({ ruleId: id, level, ...f })),
});

// Bridge each shared writer rule from core/rules/outline/outline.rules.ts onto every option.
const bridgedCoreRules: Rule<ReferenceOutlineRuleInput>[] = coreOutlineRules
  .filter((r) => CORE_WRITER_RULE_IDS.has(r.id))
  .map((coreRule) => ({
    id: coreRule.id,
    level: coreRule.level,
    enforce: coreRule.enforce,
    check: async (
      input: ReferenceOutlineRuleInput,
      cfg: RuleConfig,
    ): Promise<Finding[]> => {
      if (!coreRule.check) return [];
      const findings: Finding[] = [];
      for (const opt of input.options) {
        if (coreRule.id === 'OL-01' && opt.titleOptions.length < 3) {
          findings.push({
            ruleId: 'OL-01',
            level: coreRule.level,
            quote: opt.angle,
            message: `[${opt.angle}] Cần đúng 3 phương án title (hiện có ${opt.titleOptions.length})`,
          });
          continue;
        }
        const res = await coreRule.check(
          toCoreOutline(opt, input.seedKeyword),
          cfg,
        );
        for (const f of res) {
          findings.push({
            ...f,
            message: `[${opt.angle}] ${f.message}`,
          });
        }
      }
      return findings;
    },
  }));

const competitorSpecificRules: Rule<ReferenceOutlineRuleInput>[] = [
  rule('CO-01', 'B', (i) => {
    const out: { quote?: string; message: string }[] = [];
    for (const opt of i.options) {
      for (const sec of opt.sections) {
        const badUrls = sec.evidenceUrls.filter((u) => !i.allowedUrls.has(u));
        if (badUrls.length > 0) {
          out.push({
            quote: sec.heading,
            message: `[${opt.angle}] URL nguồn không thuộc trang đã đọc: ${badUrls.join(', ')}`,
          });
        }
      }
    }
    return out;
  }),

  rule('CO-05', 'H', (i) => {
    const out: { quote?: string; message: string }[] = [];
    for (const opt of i.options) {
      for (const sec of opt.sections) {
        const badIds = sec.candidateIds.filter(
          (id) => !i.allowedCandidateIds.has(id),
        );
        if (badIds.length > 0) {
          out.push({
            quote: sec.heading,
            message: `[${opt.angle}] Bịa candidateId không có trong dữ liệu: ${badIds.join(', ')}`,
          });
        }
      }
    }
    return out;
  }),

  rule('CO-06', 'B', (i) => {
    if (i.crawledPageCount >= 3) return [];
    const hasMandatory = i.options.some((opt) =>
      opt.sections.some((sec) => sec.group === 'mandatory'),
    );
    return hasMandatory
      ? [
          {
            message: `Chỉ đọc được ${i.crawledPageCount} trang đối thủ (< 3 trang) nên không được gán mục "mandatory" (chuyển sang "opportunity" hoặc "faq")`,
          },
        ]
      : [];
  }),

  rule('OL-02', 'B', (i, cfg) => {
    const superlatives = cfg.superlatives.map((s) => deaccent(s));
    const out: { quote?: string; message: string }[] = [];
    for (const opt of i.options) {
      for (const title of opt.titleOptions) {
        if (isAllCaps(title)) {
          out.push({
            quote: title,
            message: `[${opt.angle}] Title không được viết hoa toàn bộ`,
          });
        }
        if (EMOJI_OR_ARROW_RE.test(title) || title.includes('!')) {
          out.push({
            quote: title,
            message: `[${opt.angle}] Title không được chứa emoji, ký hiệu hoặc dấu "!"`,
          });
        }
        const norm = deaccent(title);
        const hit = superlatives.find((s) => norm.includes(s));
        if (hit) {
          out.push({
            quote: title,
            message: `[${opt.angle}] Title chứa từ tuyệt đối/giật tít ("${hit}")`,
          });
        }
      }
    }
    return out;
  }),

  rule('G-09', 'H', (i, cfg) => {
    const out: { quote?: string; message: string }[] = [];
    const domains = (i.competitorDomains ?? []).filter(Boolean);
    const seedNorm = deaccent(i.seedKeyword)
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const paddedSeed = ` ${seedNorm} `;
    const brandSlugs = extractDomainBrandSlugs(domains, seedNorm);
    const cleanDomains = domains
      .map((d) => d.toLowerCase().replace(/^www\./, '').trim())
      .filter((d) => d.length >= 4 && !d.includes('hupuna'));
    const configuredBrands = cfg.competitors
      .map((b) =>
        deaccent(b)
          .replace(/[^a-z0-9]+/g, ' ')
          .trim(),
      )
      .filter((b) => b.length >= 3 && !paddedSeed.includes(` ${b} `));

    if (
      cleanDomains.length === 0 &&
      brandSlugs.size === 0 &&
      configuredBrands.length === 0
    ) {
      return out;
    }

    for (const opt of i.options) {
      const textsToScan = [
        ...opt.titleOptions,
        opt.metaDescription ?? '',
        opt.slug ?? '',
        opt.suggestedH1 ?? '',
        ...opt.sections.map((s) => s.heading),
      ].filter(Boolean);
      for (const text of textsToScan) {
        const lower = text.toLowerCase();
        const domainHit = cleanDomains.find((d) => lower.includes(d));
        if (domainHit) {
          out.push({
            quote: text.slice(0, 80),
            message: `[${opt.angle}] Không được gắn tên miền đối thủ ("${domainHit}") vào dàn ý của Hupuna`,
          });
          continue;
        }
        const normText = deaccent(text)
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
        const paddedText = ` ${normText} `;
        const cfgHit = configuredBrands.find((b) =>
          paddedText.includes(` ${b} `),
        );
        if (cfgHit) {
          out.push({
            quote: text.slice(0, 80),
            message: `[${opt.angle}] Không được gắn tên thương hiệu đối thủ ("${cfgHit}") vào dàn ý của Hupuna`,
          });
          continue;
        }
        const tokens = normText.split(/\s+/).filter(Boolean);
        const slugHit = tokens.find((t) => brandSlugs.has(t));
        if (slugHit) {
          out.push({
            quote: text.slice(0, 80),
            message: `[${opt.angle}] Không được gắn tên thương hiệu đối thủ ("${slugHit}") vào dàn ý của Hupuna`,
          });
        }
      }
    }
    return out;
  }),

  rule('OL-11', 'B', (i) => {
    const out: { quote?: string; message: string }[] = [];
    for (const opt of i.options) {
      for (const sec of opt.sections) {
        const norm = deaccent(sec.heading).trim();
        if (GENERIC_ENDING_RE.test(norm)) {
          out.push({
            quote: sec.heading,
            message: `[${opt.angle}] Không dùng mục kết luận chung chung ("${sec.heading}")`,
          });
        }
      }
    }
    return out;
  }),

  rule('G-01', 'H', (i) => {
    const out: { quote?: string; message: string }[] = [];
    for (const opt of i.options) {
      const texts = [
        opt.summary,
        opt.metaDescription ?? '',
        ...opt.titleOptions,
        ...opt.sections.map((s) => `${s.heading} ${s.reason}`),
      ];
      for (const t of texts) {
        if (FABRICATED_CLAIM_RE.test(t)) {
          out.push({
            quote: t.slice(0, 80),
            message:
              'Không tự bịa giá, cam kết giao hàng, bảo hành hoặc chứng nhận không có trong catalog',
          });
        }
      }
    }
    return out;
  }),
];

export const referenceOutlineRules: Rule<ReferenceOutlineRuleInput>[] = [
  ...bridgedCoreRules,
  ...competitorSpecificRules,
];

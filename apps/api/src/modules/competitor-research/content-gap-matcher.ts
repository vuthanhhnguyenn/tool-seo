// Smart Content Gap matcher for Hupuna internal posts/products (Covered / Partial / Missing).
// Uses Vietnamese deaccented core-token overlap, packaging synonym families, and head-noun guarding.
import type { CoverageStatus } from '@seo/shared';
import { deaccent } from '../../core/rules/text/deaccent';
import { memoByText } from '../../core/rules/text/memo';

export type CompanyContentEntry = {
  title: string;
  url: string;
};

export type ContentMatchResult = {
  covered: boolean;
  status: CoverageStatus;
  matchScore: number;
  matchedTitle: string | null;
  matchedUrl: string | null;
  matchedUrls: string[];
};

const MATCH_STOPWORDS = new Set([
  'la',
  'gi',
  'va',
  'voi',
  'cua',
  'cho',
  'cac',
  'mot',
  'nhung',
  'duoc',
  'tai',
  've',
  'hay',
  'can',
  'nen',
  'khi',
  'thi',
  'nhu',
  'de',
  'the',
  'nao',
  'co',
  'khong',
  'trong',
  'tren',
  'duoi',
  'tu',
  'den',
  'theo',
  'gia',
  're',
  'mua',
  'ban',
  'si',
  'le',
  'tot',
  'nhat',
  'uy',
  'tin',
  'chat',
  'luong',
  'cao',
  'cap',
  'dep',
  'bao',
  'bang',
  'cach',
  'chon',
  'huong',
  'dan',
  'chi',
  'tiet',
  'hupuna',
  'viet',
  'nam',
  'tphcm',
  'hcm',
  'ha',
  'noi',
]);

const PACKAGING_SYNONYMS: readonly (readonly string[])[] = [
  ['hop', 'thung', 'box'],
  ['keo', 'dinh', 'tape'],
  ['pe', 'chit', 'boc'],
  ['xop', 'foam', 'bong'],
  ['tui', 'bao'],
];

function tokenize(text: string): string[] {
  return deaccent(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

const wordsOf = memoByText((text) => {
  const all = tokenize(text);
  const core = all.filter((t) => !MATCH_STOPWORDS.has(t));
  const tokens = core.length > 0 ? core : all;
  return { tokens, norm: all.join(' '), set: new Set(tokens) };
});

function expandSynonyms(token: string): readonly string[] {
  for (const fam of PACKAGING_SYNONYMS) {
    if (fam.includes(token)) return fam;
  }
  return [token];
}

function tokenInSet(token: string, set: Set<string>): { hit: boolean; exact: boolean } {
  if (set.has(token)) return { hit: true, exact: true };
  for (const syn of expandSynonyms(token)) {
    if (set.has(syn)) return { hit: true, exact: false };
  }
  return { hit: false, exact: false };
}

/**
 * Matches a competitor keyword/topic against Hupuna's existing posts and products,
 * returning `covered` (>=72), `partial` (42..71 with head noun match), or `missing` (<42).
 */
export function matchHupunaContent(
  query: string,
  entries: CompanyContentEntry[],
): ContentMatchResult {
  const { tokens: qTokens, norm: qNorm, set: qSet } = wordsOf(query);
  if (qTokens.length === 0 || entries.length === 0) {
    return {
      covered: false,
      status: 'missing',
      matchScore: 0,
      matchedTitle: null,
      matchedUrl: null,
      matchedUrls: [],
    };
  }

  const headToken = qTokens[0];
  const headBigramVariants: string[] = [];
  if (qTokens.length >= 2) {
    for (const a of expandSynonyms(qTokens[0])) {
      for (const b of expandSynonyms(qTokens[1])) {
        headBigramVariants.push(`${a} ${b}`);
      }
    }
  }

  const scored: { entry: CompanyContentEntry; score: number; headHit: boolean }[] = [];

  for (const entry of entries) {
    const { tokens: tTokens, norm: tNorm, set: tSet } = wordsOf(entry.title);
    if (tTokens.length === 0) continue;

    // 1. Exact phrase containment (strongest signal, guarding against tiny 1-token titles)
    if (
      qNorm.length >= 4 &&
      tNorm.length >= 4 &&
      (` ${tNorm} `.includes(` ${qNorm} `) ||
        (tTokens.length >= 2 && ` ${qNorm} `.includes(` ${tNorm} `)))
    ) {
      const lengthRatio = Math.min(qTokens.length, tTokens.length) / Math.max(qTokens.length, tTokens.length);
      const exactScore = Math.min(100, Math.round(82 + lengthRatio * 18));
      scored.push({ entry, score: exactScore, headHit: true });
      continue;
    }

    // 2. Synonym-aware recall & precision scoring
    const headCheck = tokenInSet(headToken, tSet);
    let qMatched = 0;
    let qExact = 0;
    for (const qt of qTokens) {
      const chk = tokenInSet(qt, tSet);
      if (chk.hit) {
        qMatched += 1;
        if (chk.exact) qExact += 1;
      }
    }
    if (qMatched === 0) continue;

    // Require head noun match on 2+ token queries so unrelated topics sharing only a modifier don't collide
    if (qTokens.length >= 2 && !headCheck.hit) continue;

    let tMatched = 0;
    for (const tt of tTokens) {
      if (tokenInSet(tt, qSet).hit) tMatched += 1;
    }

    const recall = qMatched / qTokens.length;
    const precision = tMatched / tTokens.length;
    const paddedTitle = ` ${tNorm} `;
    const hasHeadBigram = headBigramVariants.some((bg) =>
      paddedTitle.includes(` ${bg} `),
    );

    let score = Math.round((recall * 0.72 + precision * 0.28) * 100);
    if (hasHeadBigram) score += 10;
    if (qMatched === qTokens.length && qExact === qTokens.length) {
      score = Math.max(score, 85);
    }
    // Slight penalty if only matched via synonym rather than exact words
    if (qExact < qMatched) score = Math.max(0, score - 5);
    score = Math.min(100, score);

    if (score >= 42) {
      scored.push({ entry, score, headHit: headCheck.hit });
    }
  }

  if (scored.length === 0) {
    return {
      covered: false,
      status: 'missing',
      matchScore: 0,
      matchedTitle: null,
      matchedUrl: null,
      matchedUrls: [],
    };
  }

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  const status: CoverageStatus = best.score >= 72 ? 'covered' : 'partial';
  const relevantUrls = [
    ...new Set(
      scored
        .filter((s) => (status === 'covered' ? s.score >= 72 : s.score >= 42))
        .slice(0, 5)
        .map((s) => s.entry.url),
    ),
  ];

  return {
    covered: status === 'covered',
    status,
    matchScore: best.score,
    matchedTitle: best.entry.title,
    matchedUrl: best.entry.url,
    matchedUrls: relevantUrls,
  };
}

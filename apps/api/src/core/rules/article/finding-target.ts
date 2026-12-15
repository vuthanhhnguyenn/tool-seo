import { createHash } from 'node:crypto';
import type { FindingTarget } from '@seo/shared';
import type { Finding } from '../engine/types';
import type { ArticleDraft } from './article.type';

type TargetField = FindingTarget['field'];
type Surface = { field: TargetField; index?: number; text: string };

export type FindingTargetResolution =
  | { kind: 'located'; target: FindingTarget }
  | { kind: 'ambiguous'; candidates: FindingTarget[] }
  | { kind: 'missing' };

function surfaces(
  draft: ArticleDraft,
  faq: { question: string; answer: string }[],
): Surface[] {
  const out: Surface[] = [
    { field: 'title', text: draft.title },
    { field: 'h1', text: draft.h1 ?? '' },
    { field: 'meta', text: draft.meta },
    { field: 'slug', text: draft.slug },
    { field: 'intro', text: draft.intro },
  ];
  draft.sections.forEach((section, index) => {
    out.push(
      { field: 'heading', index, text: section.heading },
      { field: 'section', index, text: section.text },
    );
  });
  faq.forEach((item, index) => {
    out.push(
      { field: 'faqQuestion', index, text: item.question },
      { field: 'faqAnswer', index, text: item.answer },
    );
  });
  return out;
}

function contextBefore(text: string, start: number): string {
  let from = Math.max(0, start - 64);
  if (
    from > 0 &&
    from < text.length &&
    text.charCodeAt(from) >= 0xdc00 &&
    text.charCodeAt(from) <= 0xdfff &&
    text.charCodeAt(from - 1) >= 0xd800 &&
    text.charCodeAt(from - 1) <= 0xdbff
  )
    from++;
  return text.slice(from, start);
}

function contextAfter(text: string, end: number): string {
  let to = Math.min(text.length, end + 64);
  if (
    to > end &&
    to < text.length &&
    text.charCodeAt(to - 1) >= 0xd800 &&
    text.charCodeAt(to - 1) <= 0xdbff &&
    text.charCodeAt(to) >= 0xdc00 &&
    text.charCodeAt(to) <= 0xdfff
  )
    to--;
  return text.slice(end, to);
}

function makeTarget(
  surface: Surface,
  start: number,
  end: number,
): FindingTarget {
  return {
    field: surface.field,
    ...(surface.index === undefined ? {} : { index: surface.index }),
    start,
    end,
    fingerprint: createHash('sha256')
      .update(surface.text, 'utf8')
      .digest('hex'),
    context: {
      before: contextBefore(surface.text, start),
      after: contextAfter(surface.text, end),
    },
  };
}

function collectCandidates(
  draft: ArticleDraft,
  faq: { question: string; answer: string }[],
  needle: string,
): FindingTarget[] {
  const candidates: FindingTarget[] = [];
  for (const surface of surfaces(draft, faq)) {
    let start = surface.text.indexOf(needle);
    while (start !== -1) {
      candidates.push(makeTarget(surface, start, start + needle.length));
      start = surface.text.indexOf(needle, start + 1);
    }
  }
  return candidates;
}

function candidatesForQuote(
  draft: ArticleDraft,
  faq: { question: string; answer: string }[],
  quote: string,
): FindingTarget[] {
  const shortened = quote.match(/^(.*?)(?:…|\.{3})\s*$/u)?.[1]?.trimEnd();
  if (shortened) {
    const prefix = collectCandidates(draft, faq, shortened);
    if (prefix.length) return prefix;
  }
  return collectCandidates(draft, faq, quote);
}

export function findTargetCandidates(
  draft: ArticleDraft,
  faq: { question: string; answer: string }[],
  quote: string,
): FindingTarget[] {
  if (!quote) return [];
  return candidatesForQuote(draft, faq, quote);
}

export function resolveFindingTarget(
  draft: ArticleDraft,
  faq: { question: string; answer: string }[],
  finding: Pick<Finding, 'quote'>,
): FindingTargetResolution {
  if (!finding.quote) return { kind: 'missing' };
  const candidates = findTargetCandidates(draft, faq, finding.quote);
  if (candidates.length === 1)
    return { kind: 'located', target: candidates[0] };
  return candidates.length
    ? { kind: 'ambiguous', candidates }
    : { kind: 'missing' };
}

/** Attach a target only when the finding maps uniquely, or duplicate findings and occurrences pair exactly. */
export function attachFindingTargets(
  findings: Finding[],
  draft: ArticleDraft,
  faq: { question: string; answer: string }[],
): (Finding & { target?: FindingTarget })[] {
  const out: (Finding & { target?: FindingTarget })[] = findings.map(
    (finding) => ({ ...finding }),
  );
  const groups = new Map<string, number[]>();
  out.forEach((finding, index) => {
    if (!finding.quote) return;
    const key = `${finding.ruleId}\u0000${finding.quote}`;
    groups.set(key, [...(groups.get(key) ?? []), index]);
  });

  for (const indexes of groups.values()) {
    const quote = out[indexes[0]].quote!;
    const candidates = candidatesForQuote(draft, faq, quote);
    if (candidates.length === 1) {
      out[indexes[0]].target = candidates[0];
    } else if (candidates.length > 1 && candidates.length === indexes.length) {
      indexes.forEach((index, candidateIndex) => {
        out[index].target = candidates[candidateIndex];
      });
    }
  }
  return out;
}

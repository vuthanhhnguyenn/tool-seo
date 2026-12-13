// Resolve the true SEO topic keyword for a competitor run, preventing competitor domains
// (stored in `run.focusKeyword` during `domain` mode) from leaking into outlines, LSI, or writing handoff.

const DOMAIN_LIKE_RE =
  /^(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\/?$/i;

export function isDomainLikeQuery(value: string): boolean {
  return DOMAIN_LIKE_RE.test(value.trim());
}

export function resolveRunTopicKeyword(
  run: {
    researchMode?: 'cluster' | 'keyword' | 'domain';
    focusKeyword: string;
    secondaryKeywords?: string[];
  },
  fallbackKeywords: string[] = [],
): string {
  const rawFocus = run.focusKeyword.trim();
  if (run.researchMode === 'domain' || isDomainLikeQuery(rawFocus)) {
    const fromSecondary = (run.secondaryKeywords ?? []).find(
      (k) => k.trim().length > 0 && !isDomainLikeQuery(k),
    );
    if (fromSecondary) return fromSecondary.trim();

    const fromFallback = fallbackKeywords.find(
      (k) => k.trim().length > 0 && !isDomainLikeQuery(k),
    );
    return fromFallback ? fromFallback.trim() : '';
  }
  return rawFocus;
}

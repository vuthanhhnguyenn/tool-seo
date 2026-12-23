import type { AiProviderKind } from '@seo/shared';

/**
 * The code appends `/chat/completions` (openai) or `/v1/messages` (anthropic). A bare
 * host answers the first one with its web page, so the usual `/v1` is added for it;
 * for the second, a pasted `/v1` is dropped.
 */
export function normalizeBaseUrl(kind: AiProviderKind, value: string): string {
  const url = value
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(chat\/completions|messages)$/, '');
  if (kind === 'anthropic') return url.replace(/\/v1$/, '');
  return /^https?:\/\/[^/]+$/i.test(url) ? `${url}/v1` : url;
}

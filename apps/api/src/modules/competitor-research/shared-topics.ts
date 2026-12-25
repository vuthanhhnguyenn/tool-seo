import type { CompetitorTopic } from '@seo/shared';
import {
  cleanCandidatePhrase,
  isPageChrome,
  normalizeCandidateKey,
} from './candidate-extractor';

const MAX_TOPICS = 12;
/** "2.1 ": cleanCandidatePhrase only takes the first number away. */
const SUB_NUMBER = /^\d+(?:\.\d+)+\.?\s*/;
const COMPANY = /^(?:cong ty|xi nghiep|doanh nghiep|co so san xuat)\b/;

/**
 * Topics an article has to cover when no AI has read the competitors: headings that at least two
 * different sites share. One site's headings are mostly its product names, branches and menus.
 */
export function sharedTopics(
  topics: CompetitorTopic[],
  focusKeyword: string,
): string[] {
  const seen = new Set(['', normalizeCandidateKey(focusKeyword)]);
  const shared: string[] = [];
  for (const { topic, normalizedTopic, sourceUrls } of topics) {
    // Without its own heading a topic is only a piece of one, with the accents gone.
    if (topic === normalizedTopic || siteCount(sourceUrls) < 2) continue;
    const text = cleanCandidatePhrase(topic.replace(SUB_NUMBER, ''));
    const key = normalizeCandidateKey(text);
    if (seen.has(key) || isPageChrome(key) || COMPANY.test(key)) continue;
    seen.add(key);
    shared.push(text);
  }
  return shared.slice(0, MAX_TOPICS);
}

function siteCount(urls: string[]): number {
  return new Set(urls.map((url) => new URL(url).hostname.replace(/^www\./, '')))
    .size;
}

import { toPlainText } from './html';

export type PostHeading = { level: 2 | 3; text: string };

export function parseHeadings(html: string): PostHeading[] {
  const headings: PostHeading[] = [];
  const seen = new Set<string>();
  let inFaq = false;
  const content = html.replace(
    /<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,
    '',
  );

  for (const [, tag, inner] of content.matchAll(
    /<h([23])\b(?:[^>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/h\1\s*>/gi,
  )) {
    const level = tag === '2' ? 2 : 3;
    const text = toPlainText(inner)
      .replace(/^\\+\s*/, '')
      .replace(/:+$/, '')
      .trim();
    const key = text.toLowerCase();
    if (level === 2) {
      const folded = key.normalize('NFD').replace(/\p{M}/gu, '');
      inFaq = folded.startsWith('cau hoi thuong') || folded.startsWith('faq');
    }
    if (inFaq || !text || text.length > 120 || seen.has(key)) continue;

    headings.push({ level, text });
    seen.add(key);
    if (headings.length === 20) break;
  }
  return headings;
}

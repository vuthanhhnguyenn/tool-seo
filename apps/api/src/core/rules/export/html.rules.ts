// EX-05: exported HTML may only use the whitelisted tags, no attributes except img src/alt.
import type { Rule } from '../engine/types';

const ALLOWED = new Set([
  'h1',
  'h2',
  'h3',
  'p',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'strong',
  'em',
  'img',
]);

export const htmlRules: Rule<string>[] = [
  {
    id: 'EX-05',
    level: 'H',
    enforce: ['C'],
    check: (html) => {
      const out: string[] = [];
      if (html.includes('<!--')) out.push('Có comment HTML');
      for (const m of html.matchAll(/<\/?\s*([a-zA-Z0-9]+)([^>]*)>/g)) {
        const tag = m[1].toLowerCase();
        if (!ALLOWED.has(tag)) {
          out.push(`Thẻ không cho phép: <${tag}>`);
          continue;
        }
        const attrs = [...m[2].matchAll(/([a-zA-Z-:]+)\s*=/g)].map((a) =>
          a[1].toLowerCase(),
        );
        const ok = tag === 'img' ? ['src', 'alt'] : [];
        for (const a of attrs)
          if (!ok.includes(a))
            out.push(`Thuộc tính không cho phép: ${a} trên <${tag}>`);
      }
      return out.map((message) => ({
        ruleId: 'EX-05',
        level: 'H' as const,
        message,
      }));
    },
  },
];

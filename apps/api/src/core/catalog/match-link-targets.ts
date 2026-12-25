import { memoByText } from '../rules/text/memo';

export type LinkTarget = {
  id: string;
  title: string;
  url: string;
  kind: 'post' | 'page' | 'product';
  summary?: string;
  purpose?: string;
  evidenceId?: string;
};

/** Lower case without accents, split into words. */
const tokens = memoByText((s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .split(/[^a-z0-9]+/)
    .filter(Boolean),
);

/** Home, contact, policy and about pages are never worth an anchor. */
function skip(url: string): boolean {
  let path: string;
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    path = url.toLowerCase();
  }
  return (
    path === '' ||
    path === '/' ||
    /\/(lien-he|chinh-sach|gioi-thieu|dang-nhap|login|my-account|wp-login\.php)(?:[-/]|$)/.test(
      path,
    )
  );
}

/** Pages and products that share words with the article, best match first: candidates the AI may link to. */
export function matchLinkTargets(
  posts: {
    id?: number;
    title: string;
    url: string;
    type?: string;
    summary?: string;
  }[],
  products: { id: number; name: string; url: string; description?: string }[],
  terms: string[],
  limit = 20,
): LinkTarget[] {
  const wanted = new Set(terms.flatMap(tokens));
  if (wanted.size === 0) return [];
  const score = (title: string) =>
    new Set(tokens(title).filter((w) => wanted.has(w))).size;
  type Scored = LinkTarget & { score: number; product: boolean };
  const all: Scored[] = [
    ...products.map((p): Scored => ({
      id: `product:${p.id}`,
      title: p.name,
      url: p.url,
      kind: 'product' as const,
      ...(p.description?.trim()
        ? { summary: p.description.trim().slice(0, 500) }
        : {}),
      score: score(p.name),
      product: true,
    })),
    ...posts.map((p, i): Scored => ({
      id: `post:${p.id ?? i}`,
      title: p.title,
      url: p.url,
      kind: p.type === 'page' ? 'page' : 'post',
      ...(p.summary?.trim() ? { summary: p.summary.trim().slice(0, 500) } : {}),
      score: score(p.title),
      product: false,
    })),
  ];
  return all
    .filter((t) => t.score > 0 && !skip(t.url))
    .sort((a, b) => b.score - a.score || Number(b.product) - Number(a.product))
    .slice(0, limit)
    .map(({ id, title, url, kind, summary }) => ({
      id,
      title,
      url,
      kind,
      ...(summary ? { summary } : {}),
    }));
}

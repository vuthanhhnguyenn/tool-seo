// Reads the public WordPress / WooCommerce endpoints of the company website. Read only.
import { z } from 'zod';
import { toPlainText, toStructuredText } from './html';
import { parseHeadings, type PostHeading } from './post-headings';

export type CatalogProduct = {
  id: number;
  name: string;
  url: string;
  groupIds: number[];
  attributes: { name: string; values: string[] }[];
  description: string;
  /** Rank Math noindex (product API only): never a link target. */
  noindex?: boolean;
  /** Current price in VND as the site shows it; product API only, absent when the site has none. */
  price?: string;
  shortDescription?: string;
  /** Rank Math focus keyword (product API only). */
  focusKeyword?: string;
};
export type ProductGroup = {
  id: number;
  parentId: number;
  name: string;
  count: number;
};
export type SitePost = {
  id: number;
  title: string;
  url: string;
  summary?: string;
  headings?: PostHeading[];
};

const text = z.string().default('');
// The Woo Store branch reads no price; only the company product API (rawApiProduct) does.
const rawProduct = z.object({
  id: z.number(),
  name: text,
  permalink: text,
  categories: z.array(z.object({ id: z.number() })).default([]),
  attributes: z
    .array(
      z.object({
        name: text,
        terms: z.array(z.object({ name: text })).default([]),
      }),
    )
    .default([]),
  description: text,
});
// The company product plugin (sp-api/v1): same product, attributes already flattened.
const rawApiProduct = rawProduct.extend({
  price: text,
  short_description: text,
  attributes: z
    .array(z.object({ name: text, values: z.array(text).default([]) }))
    .default([]),
  seo: z
    .object({
      robots: z.array(z.string()).default([]),
      focus_keyword: text,
    })
    .default({ robots: [], focus_keyword: '' }),
});
const rawGroup = z.object({
  id: z.number(),
  parent: z.number().default(0),
  name: text,
  count: z.number().default(0),
});
const rawPost = z.object({
  id: z.number(),
  link: text,
  title: z.object({ rendered: text }),
  excerpt: z.object({ rendered: text }).default({ rendered: '' }),
  content: z.object({ rendered: text }).default({ rendered: '' }),
});

export function parseProduct(raw: unknown): CatalogProduct {
  const p = rawProduct.parse(raw);
  return {
    id: p.id,
    name: toPlainText(p.name),
    url: p.permalink,
    groupIds: p.categories.map((c) => c.id),
    attributes: p.attributes.map((a) => ({
      name: toPlainText(a.name),
      values: a.terms.map((t) => toPlainText(t.name)).filter(Boolean),
    })),
    description: toPlainText(p.description),
  };
}

export function parseApiProduct(raw: unknown): CatalogProduct {
  const p = rawApiProduct.parse(raw);
  return {
    id: p.id,
    name: toPlainText(p.name),
    url: p.permalink,
    groupIds: p.categories.map((c) => c.id),
    attributes: p.attributes.map((a) => ({
      name: toPlainText(a.name),
      values: a.values.map(toPlainText).filter(Boolean),
    })),
    description: toStructuredText(p.description),
    ...(Number(p.price) > 0 ? { price: p.price } : {}),
    ...(p.short_description
      ? { shortDescription: toPlainText(p.short_description) }
      : {}),
    ...(p.seo.focus_keyword
      ? { focusKeyword: toPlainText(p.seo.focus_keyword) }
      : {}),
    ...(p.seo.robots.includes('noindex') ? { noindex: true } : {}),
  };
}

export function parseGroup(raw: unknown): ProductGroup {
  const g = rawGroup.parse(raw);
  return {
    id: g.id,
    parentId: g.parent,
    name: toPlainText(g.name),
    count: g.count,
  };
}

export function parsePost(raw: unknown): SitePost {
  const p = rawPost.parse(raw);
  const headings = parseHeadings(p.content.rendered);
  return {
    id: p.id,
    title: toPlainText(p.title.rendered),
    url: p.link,
    summary: toPlainText(p.excerpt.rendered),
    ...(headings.length ? { headings } : {}),
  };
}

export async function fetchAll<T>(
  baseUrl: string,
  path: string,
  parse: (raw: unknown) => T,
  fetchImpl: typeof fetch = fetch,
  headers: Record<string, string> = {},
): Promise<T[]> {
  const out: T[] = [];
  let pages = 1;
  for (let page = 1; page <= pages; page++) {
    const url = new URL(path, baseUrl);
    url.searchParams.set('per_page', '100');
    url.searchParams.set('page', String(page));
    const res = await fetchImpl(url.toString(), {
      headers,
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`Website trả HTTP ${res.status} cho ${path}`);
    pages = Number(res.headers.get('x-wp-totalpages') ?? '1') || 1;
    // wp-json lists are bare arrays; the product API wraps them in { items }.
    out.push(
      ...z
        .union([
          z.array(z.unknown()),
          z.object({ items: z.array(z.unknown()) }).transform((b) => b.items),
        ])
        .parse(await res.json())
        .map(parse),
    );
  }
  return out;
}

/** The group itself and every group below it. */
export function descendants(groups: ProductGroup[], id: number): number[] {
  const out = [id];
  for (let i = 0; i < out.length; i++)
    for (const g of groups)
      if (g.parentId === out[i] && !out.includes(g.id)) out.push(g.id);
  return out;
}

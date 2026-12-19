import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { CompanyInfoSchema, type CompanyInfo } from '@seo/shared';
import type { Db, MongoClient } from 'mongodb';
import { ENV, type Env } from '../config/env';
import {
  CORE,
  type ProductDoc,
  type ProductGroupDoc,
  type SettingDoc,
  type SitePostDoc,
} from '../db/collections';
import { fromDoc, toDoc } from '../db/ids';
import { MONGO, MONGO_CLIENT } from '../db/mongo.module';
import { matchLinkTargets, type LinkTarget } from './match-link-targets';
import { matchOutlines } from './match-outlines';
import { matchPosts } from './match-posts';
import {
  allowedSiteHosts,
  configuredTargets,
  fetchSitemapTargets,
  normalizeTargets,
  type SitemapTargetSnapshot,
} from './sitemap-targets';
import {
  type CatalogProduct,
  descendants,
  fetchAll,
  parseApiProduct,
  parseGroup,
  parsePost,
  parseProduct,
  type ProductGroup,
  type SitePost,
} from './woo';

const COMPANY_KEY = 'company';
const SITEMAP_KEY = 'catalog-sitemap-targets';

export type SyncResult = { products: number; groups: number; posts: number };
export type CatalogSummary = {
  groups: number;
  products: number;
  posts: number;
  pages: number;
  /** Latest product sync time, null when the catalog was never synced. */
  syncedAt: string | null;
};

/** Everything the synchronous readers need, loaded once at startup and after every sync. */
type Snapshot = {
  groups: ProductGroup[];
  products: (CatalogProduct & { syncedAt: string })[];
  posts: (SitePost & { type: 'post' | 'page' })[];
  sitemap: SitemapTargetSnapshot | null;
  company: CompanyInfo;
};

@Injectable()
export class CatalogService implements OnModuleInit {
  /** Same seam as PageFetcherService: tests swap the website fetcher. */
  fetchImpl: typeof fetch = fetch;

  private snapshot: Snapshot = {
    groups: [],
    products: [],
    posts: [],
    sitemap: null,
    company: CompanyInfoSchema.parse({}),
  };

  constructor(
    @Inject(MONGO) private readonly db: Db,
    @Inject(MONGO_CLIENT) private readonly client: MongoClient,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.loadSnapshot();
  }

  private async loadSnapshot(): Promise<void> {
    const [groupDocs, productDocs, postDocs, companyDoc, sitemapDoc] =
      await Promise.all([
        this.db
          .collection<ProductGroupDoc>(CORE.productGroups)
          .find()
          .sort({ _id: 1 })
          .toArray(),
        this.db
          .collection<ProductDoc>(CORE.products)
          .find()
          .sort({ _id: 1 })
          .toArray(),
        this.db
          .collection<SitePostDoc>(CORE.sitePosts)
          .find()
          .sort({ _id: 1 })
          .toArray(),
        this.db.collection<SettingDoc>(CORE.settings).findOne({
          _id: COMPANY_KEY,
        }),
        this.db.collection<SettingDoc>(CORE.settings).findOne({
          _id: SITEMAP_KEY,
        }),
      ]);
    const sitemapValue = sitemapDoc?.value as
      Partial<SitemapTargetSnapshot> | undefined;
    const rawSitemapUrls = Array.isArray(sitemapValue?.urls)
      ? sitemapValue.urls
      : null;
    const sitemapUrls = normalizeTargets(
      rawSitemapUrls?.filter(
        (url): url is string => typeof url === 'string',
      ) ?? [],
      allowedSiteHosts(this.env.SITE_URL),
    );
    const sitemap =
      sitemapValue &&
      rawSitemapUrls &&
      typeof sitemapValue.syncedAt === 'string' &&
      (rawSitemapUrls.length === 0 || sitemapUrls.length > 0)
        ? {
            urls: sitemapUrls,
            syncedAt: sitemapValue.syncedAt,
          }
        : null;
    this.snapshot = {
      groups: groupDocs.map((g) => fromDoc(g)),
      products: productDocs.map((p) => fromDoc(p)),
      posts: postDocs.map((p) => ({
        id: p._id,
        title: p.title,
        url: p.url,
        type: p.type,
        ...(p.summary ? { summary: p.summary } : {}),
        ...(p.headings?.length ? { headings: p.headings } : {}),
      })),
      sitemap,
      company: CompanyInfoSchema.parse(companyDoc?.value ?? {}),
    };
  }

  /** Fetches everything first, then writes in one transaction: a failed sync keeps the old data. */
  async sync(progress: (p: number) => Promise<void>): Promise<SyncResult> {
    const base = this.env.SITE_URL;
    const apiKey = this.env.SITE_PRODUCT_API_KEY;
    const groups = await fetchAll(
      base,
      '/wp-json/wc/store/v1/products/categories',
      parseGroup,
      this.fetchImpl,
    );
    await progress(20);
    const items = apiKey
      ? await fetchAll(
          base,
          '/wp-json/sp-api/v1/products?full=1&status=publish',
          parseApiProduct,
          this.fetchImpl,
          { 'X-API-Key': apiKey },
        )
      : await fetchAll(
          base,
          '/wp-json/wc/store/v1/products',
          parseProduct,
          this.fetchImpl,
        );
    await progress(50);
    const posts = await fetchAll(
      base,
      '/wp-json/wp/v2/posts',
      parsePost,
      this.fetchImpl,
    );
    await progress(80);
    const pages = await fetchAll(
      base,
      '/wp-json/wp/v2/pages',
      parsePost,
      this.fetchImpl,
    );

    // The product API says which products are published and indexable, so the
    // sitemap is only read without it.
    const refreshedSitemap = apiKey
      ? null
      : (configuredTargets(
          this.env.CATALOG_SITEMAP_URLS,
          allowedSiteHosts(base),
        ) ?? (await fetchSitemapTargets(base, this.fetchImpl)));
    const sitemapSnapshot = refreshedSitemap
      ? { urls: refreshedSitemap, syncedAt: new Date().toISOString() }
      : null;

    const syncedAt = new Date().toISOString();
    const session = this.client.startSession();
    try {
      await session.withTransaction(async () => {
        const opts = { session };
        const groupCol = this.db.collection<ProductGroupDoc>(
          CORE.productGroups,
        );
        const productCol = this.db.collection<ProductDoc>(CORE.products);
        const postCol = this.db.collection<SitePostDoc>(CORE.sitePosts);
        const settingsCol = this.db.collection<SettingDoc>(CORE.settings);
        await groupCol.deleteMany({}, opts);
        await productCol.deleteMany({}, opts);
        await postCol.deleteMany({}, opts);
        if (groups.length)
          await groupCol.insertMany(
            groups.map((g) => toDoc(g)),
            opts,
          );
        if (items.length)
          await productCol.insertMany(
            items.map((p) => ({ ...toDoc(p), syncedAt })),
            opts,
          );
        for (const [type, list] of [
          ['post', posts],
          ['page', pages],
        ] as const)
          if (list.length)
            await postCol.insertMany(
              list.map((p) => ({ ...toDoc(p), type, syncedAt })),
              opts,
            );
        if (apiKey) await settingsCol.deleteOne({ _id: SITEMAP_KEY }, opts);
        else if (sitemapSnapshot)
          await settingsCol.updateOne(
            { _id: SITEMAP_KEY },
            { $set: { value: sitemapSnapshot } },
            { upsert: true, ...opts },
          );
      });
    } finally {
      await session.endSession();
    }

    await this.loadSnapshot();
    return {
      products: items.length,
      groups: groups.length,
      posts: posts.length + pages.length,
    };
  }

  groups(): ProductGroup[] {
    return this.snapshot.groups;
  }

  /** Totals for the Website screen: no search needed, and zeros before the first sync. */
  summary(): CatalogSummary {
    const { groups, products, posts } = this.snapshot;
    const syncedAt = products.reduce<string | null>(
      (latest, p) => (latest === null || p.syncedAt > latest ? p.syncedAt : latest),
      null,
    );
    return {
      groups: groups.length,
      products: products.length,
      posts: posts.filter((p) => p.type === 'post').length,
      pages: posts.filter((p) => p.type === 'page').length,
      syncedAt,
    };
  }

  /** Products of a group and its sub-groups; all products without a group id. */
  products(groupId?: number): CatalogProduct[] {
    const all = this.snapshot.products;
    if (groupId === undefined) return all;
    const ids = new Set(descendants(this.snapshot.groups, groupId));
    return all.filter((p) => p.groupIds.some((id) => ids.has(id)));
  }

  outlines(query: string) {
    return matchOutlines(this.snapshot.posts, query);
  }

  posts(query: string): { title: string; url: string }[] {
    return matchPosts(this.snapshot.posts, query).map(({ title, url }) => ({
      title,
      url,
    }));
  }

  /** Pages and products an article may link to, best word match first. */
  linkTargets(terms: string[]): LinkTarget[] {
    const allowedHosts = allowedSiteHosts(this.env.SITE_URL);
    const sitemapUrls = new Set(this.snapshot.sitemap?.urls ?? []);
    const seen = new Set<string>();
    return matchLinkTargets(
      this.snapshot.posts,
      this.snapshot.products.filter((p) => !p.noindex),
      terms,
    ).flatMap((target) => {
      const [url] = normalizeTargets([target.url], allowedHosts);
      if (
        !url ||
        seen.has(url) ||
        (this.snapshot.sitemap !== null && !sitemapUrls.has(url))
      ) {
        return [];
      }
      seen.add(url);
      return [{ ...target, url }];
    });
  }

  company(): CompanyInfo {
    return this.snapshot.company;
  }

  async saveCompany(info: CompanyInfo): Promise<CompanyInfo> {
    await this.db
      .collection<SettingDoc>(CORE.settings)
      .updateOne(
        { _id: COMPANY_KEY },
        { $set: { value: info } },
        { upsert: true },
      );
    this.snapshot = { ...this.snapshot, company: info };
    return info;
  }
}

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
import { matchPosts } from './match-posts';
import {
  type CatalogProduct,
  descendants,
  fetchAll,
  parseGroup,
  parsePost,
  parseProduct,
  type ProductGroup,
} from './woo';

const COMPANY_KEY = 'company';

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
  posts: { title: string; url: string; type: 'post' | 'page' }[];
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
    const [groupDocs, productDocs, postDocs, companyDoc] = await Promise.all([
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
    ]);
    this.snapshot = {
      groups: groupDocs.map((g) => fromDoc(g)),
      products: productDocs.map((p) => fromDoc(p)),
      posts: postDocs.map((p) => ({
        title: p.title,
        url: p.url,
        type: p.type,
      })),
      company: CompanyInfoSchema.parse(companyDoc?.value ?? {}),
    };
  }

  /** Fetches everything first, then writes in one transaction: a failed sync keeps the old data. */
  async sync(progress: (p: number) => Promise<void>): Promise<SyncResult> {
    const base = this.env.SITE_URL;
    const groups = await fetchAll(
      base,
      '/wp-json/wc/store/v1/products/categories',
      parseGroup,
      this.fetchImpl,
    );
    await progress(20);
    const items = await fetchAll(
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

  posts(query: string): { title: string; url: string }[] {
    return matchPosts(this.snapshot.posts, query).map(({ title, url }) => ({
      title,
      url,
    }));
  }

  /** Pages and products an article may link to, best word match first. */
  linkTargets(terms: string[]): LinkTarget[] {
    return matchLinkTargets(this.snapshot.posts, this.snapshot.products, terms);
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

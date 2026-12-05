import { Inject, Injectable } from '@nestjs/common';
import { CompanyInfoSchema, type CompanyInfo } from '@seo/shared';
import { eq } from 'drizzle-orm';
import { ENV, type Env } from '../config/env';
import { DB, type Db } from '../db/db.module';
import { productGroups, products, settings, sitePosts } from '../db/schema';
import {
  type CatalogProduct,
  descendants,
  fetchAll,
  parseGroup,
  parsePost,
  parseProduct,
  type ProductGroup,
} from './woo';
import { matchPosts } from './match-posts';

const COMPANY_KEY = 'company';

export type SyncResult = { products: number; groups: number; posts: number };

@Injectable()
export class CatalogService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Fetches everything first, then writes in one transaction: a failed sync keeps the old data. */
  async sync(progress: (p: number) => Promise<void>): Promise<SyncResult> {
    const base = this.env.SITE_URL;
    const groups = await fetchAll(
      base,
      '/wp-json/wc/store/v1/products/categories',
      parseGroup,
    );
    await progress(20);
    const items = await fetchAll(
      base,
      '/wp-json/wc/store/v1/products',
      parseProduct,
    );
    await progress(50);
    const posts = await fetchAll(base, '/wp-json/wp/v2/posts', parsePost);
    await progress(80);
    const pages = await fetchAll(base, '/wp-json/wp/v2/pages', parsePost);

    const syncedAt = new Date().toISOString();
    this.db.transaction((tx) => {
      tx.delete(productGroups).run();
      tx.delete(products).run();
      tx.delete(sitePosts).run();
      for (const g of groups)
        tx.insert(productGroups).values(g).onConflictDoNothing().run();
      for (const p of items)
        tx.insert(products)
          .values({ ...p, syncedAt })
          .onConflictDoNothing()
          .run();
      for (const [type, list] of [
        ['post', posts],
        ['page', pages],
      ] as const)
        for (const p of list)
          tx.insert(sitePosts)
            .values({ ...p, type, syncedAt })
            .onConflictDoNothing()
            .run();
    });
    return {
      products: items.length,
      groups: groups.length,
      posts: posts.length + pages.length,
    };
  }

  groups(): ProductGroup[] {
    return this.db.select().from(productGroups).all();
  }

  /** Products of a group and its sub-groups; all products without a group id. */
  products(groupId?: number): CatalogProduct[] {
    const all = this.db.select().from(products).all();
    if (groupId === undefined) return all;
    const ids = new Set(descendants(this.groups(), groupId));
    return all.filter((p) => p.groupIds.some((id) => ids.has(id)));
  }

  posts(query: string): { title: string; url: string }[] {
    const all = this.db
      .select({ title: sitePosts.title, url: sitePosts.url })
      .from(sitePosts)
      .all();
    return matchPosts(all, query);
  }

  company(): CompanyInfo {
    const row = this.db
      .select()
      .from(settings)
      .where(eq(settings.key, COMPANY_KEY))
      .get();
    return CompanyInfoSchema.parse(row?.value ?? {});
  }

  saveCompany(info: CompanyInfo): CompanyInfo {
    this.db
      .insert(settings)
      .values({ key: COMPANY_KEY, value: info })
      .onConflictDoUpdate({ target: settings.key, set: { value: info } })
      .run();
    return info;
  }
}

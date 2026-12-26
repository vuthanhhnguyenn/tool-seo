import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  WpPublishMatchesSchema,
  WpPublishPageSchema,
  WpPublishRecordSchema,
  WpSiteSchema,
  type CreateWpSite,
  type RecordWpPublish,
  type SyncWpPublishStatus,
  type UpdateWpSite,
  type WpPostStatus,
  type WpPublishMatches,
  type WpPublishPage,
  type WpPublishRecord,
  type WpSite,
} from '@seo/shared';
import { randomUUID } from 'node:crypto';
import type { Collection, Db, Filter } from 'mongodb';
import { MONGO } from '../../core/db/mongo.module';

type WpSiteDoc = { _id: string } & Omit<WpSite, 'id' | 'publishedCount'>;
type WpPublishDoc = {
  _id: string;
  focusKeywordNorm: string;
} & Omit<WpPublishRecord, 'id'>;

/** Strips paths, `/wp-admin`, and trailing slashes into a clean HTTPS origin. */
export function normalizeWpOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new BadRequestException('Hãy nhập địa chỉ website WordPress.');
  }
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new BadRequestException('Địa chỉ website WordPress không hợp lệ.');
  }
  if (url.protocol !== 'https:') {
    throw new BadRequestException(
      'Website WordPress phải dùng HTTPS để kết nối bằng Mật khẩu ứng dụng.',
    );
  }
  return url.origin.toLowerCase();
}

export function normalizeKeywordKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toSiteDto(doc: WpSiteDoc, publishedCount = 0): WpSite {
  const { _id, ...rest } = doc;
  return WpSiteSchema.parse({ id: _id, ...rest, publishedCount });
}

function toPublishDto(doc: WpPublishDoc): WpPublishRecord {
  const { _id, focusKeywordNorm: _norm, ...rest } = doc;
  void _norm;
  return WpPublishRecordSchema.parse({ id: _id, ...rest });
}

@Injectable()
export class WordpressService implements OnModuleInit {
  private readonly sites: Collection<WpSiteDoc>;
  private readonly publishes: Collection<WpPublishDoc>;

  constructor(@Inject(MONGO) db: Db) {
    this.sites = db.collection<WpSiteDoc>('wp_sites');
    this.publishes = db.collection<WpPublishDoc>('wp_publishes');
  }

  async onModuleInit(): Promise<void> {
    await Promise.all([
      this.sites.createIndex({ siteUrl: 1 }, { unique: true }),
      this.sites.createIndex({ role: 1, name: 1 }),
      this.publishes.createIndex({ updatedAt: -1 }),
      this.publishes.createIndex({ siteId: 1, updatedAt: -1 }),
      this.publishes.createIndex({ articleId: 1, updatedAt: -1 }),
      this.publishes.createIndex({ focusKeywordNorm: 1 }),
      this.publishes.createIndex({ siteId: 1, wpPostId: 1 }, { unique: true }),
    ]).catch(() => undefined);
  }

  async listSites(): Promise<WpSite[]> {
    const [docs, counts] = await Promise.all([
      this.sites.find({}).sort({ role: 1, name: 1 }).toArray(),
      this.publishes
        .aggregate<{ _id: string; count: number }>([
          { $group: { _id: '$siteId', count: { $sum: 1 } } },
        ])
        .toArray(),
    ]);
    const countMap = new Map(counts.map((c) => [c._id, c.count]));
    return docs.map((doc) => toSiteDto(doc, countMap.get(doc._id) ?? 0));
  }

  async createSite(body: CreateWpSite): Promise<WpSite> {
    const siteUrl = normalizeWpOrigin(body.siteUrl);
    const existing = await this.sites.findOne({ siteUrl });
    if (existing) {
      throw new ConflictException(
        `Website ${siteUrl} đã có trong danh sách (${existing.name}).`,
      );
    }
    const now = new Date().toISOString();
    const doc: WpSiteDoc = {
      _id: `wps_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      name: body.name,
      siteUrl,
      role: body.role,
      topic: body.topic,
      note: body.note,
      pluginVersion: null,
      rankMath: null,
      forceDraft: null,
      defaultCategory: null,
      lastCheckedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.sites.insertOne(doc);
    return toSiteDto(doc, 0);
  }

  async updateSite(id: string, body: UpdateWpSite): Promise<WpSite> {
    const existing = await this.sites.findOne({ _id: id });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy website ${id}`);
    }
    const nextUrl =
      body.siteUrl !== undefined
        ? normalizeWpOrigin(body.siteUrl)
        : existing.siteUrl;
    if (nextUrl !== existing.siteUrl) {
      const clash = await this.sites.findOne({
        siteUrl: nextUrl,
        _id: { $ne: id },
      });
      if (clash) {
        throw new ConflictException(
          `Địa chỉ ${nextUrl} đã được dùng cho website "${clash.name}".`,
        );
      }
    }

    const now = new Date().toISOString();
    const patch: Partial<WpSiteDoc> = { updatedAt: now };
    if (body.name !== undefined) patch.name = body.name;
    if (body.siteUrl !== undefined) patch.siteUrl = nextUrl;
    if (body.role !== undefined) patch.role = body.role;
    if (body.topic !== undefined) patch.topic = body.topic;
    if (body.note !== undefined) patch.note = body.note;
    if (body.pluginVersion !== undefined)
      patch.pluginVersion = body.pluginVersion;
    if (body.rankMath !== undefined) patch.rankMath = body.rankMath;
    if (body.forceDraft !== undefined) patch.forceDraft = body.forceDraft;
    if (body.defaultCategory !== undefined)
      patch.defaultCategory = body.defaultCategory;
    if (body.lastCheckedAt !== undefined)
      patch.lastCheckedAt = body.lastCheckedAt;

    await this.sites.updateOne({ _id: id }, { $set: patch });

    if (
      body.name !== undefined ||
      body.siteUrl !== undefined ||
      body.role !== undefined
    ) {
      await this.publishes.updateMany(
        { siteId: id },
        {
          $set: {
            siteName: patch.name ?? existing.name,
            siteUrl: patch.siteUrl ?? existing.siteUrl,
            siteRole: patch.role ?? existing.role,
          },
        },
      );
    }

    const [updated, count] = await Promise.all([
      this.sites.findOne({ _id: id }),
      this.publishes.countDocuments({ siteId: id }),
    ]);
    if (!updated) throw new NotFoundException(`Không tìm thấy website ${id}`);
    return toSiteDto(updated, count);
  }

  async removeSite(id: string): Promise<{ deleted: true; id: string }> {
    const res = await this.sites.deleteOne({ _id: id });
    if (res.deletedCount === 0) {
      throw new NotFoundException(`Không tìm thấy website ${id}`);
    }
    return { deleted: true, id };
  }

  async listPublishes(params: {
    limit: number;
    offset: number;
    siteId?: string;
    status?: WpPostStatus;
    q?: string;
    articleId?: number;
  }): Promise<WpPublishPage> {
    const baseFilter: Filter<WpPublishDoc> = {};
    if (params.siteId) baseFilter.siteId = params.siteId;
    if (params.articleId) baseFilter.articleId = params.articleId;
    const trimmed = params.q?.trim();
    if (trimmed) {
      const rx = { $regex: escapeRegex(trimmed), $options: 'i' };
      baseFilter.$or = [
        { articleTitle: rx },
        { focusKeyword: rx },
        { slug: rx },
        { siteName: rx },
        { siteUrl: rx },
      ];
    }

    const filter: Filter<WpPublishDoc> = { ...baseFilter };
    if (params.status) filter.wpStatus = params.status;

    const [docs, total, grouped] = await Promise.all([
      this.publishes
        .find(filter)
        .sort({ updatedAt: -1 })
        .skip(params.offset)
        .limit(params.limit)
        .toArray(),
      this.publishes.countDocuments(filter),
      this.publishes
        .aggregate<{ _id: string; count: number }>([
          { $match: baseFilter },
          { $group: { _id: '$wpStatus', count: { $sum: 1 } } },
        ])
        .toArray(),
    ]);

    let allTotal = 0;
    let draft = 0;
    let publish = 0;
    let other = 0;
    for (const row of grouped) {
      allTotal += row.count;
      if (row._id === 'draft') draft += row.count;
      else if (row._id === 'publish') publish += row.count;
      else other += row.count;
    }

    return WpPublishPageSchema.parse({
      items: docs.map(toPublishDto),
      total,
      limit: params.limit,
      offset: params.offset,
      counts: { total: allTotal, draft, publish, other },
    });
  }

  async checkArticleMatches(
    articleId: number,
    keyword?: string,
  ): Promise<WpPublishMatches> {
    const norm = keyword ? normalizeKeywordKey(keyword) : '';
    const [byArticleDocs, byKeywordDocs] = await Promise.all([
      this.publishes.find({ articleId }).sort({ updatedAt: -1 }).toArray(),
      norm
        ? this.publishes
            .find({
              focusKeywordNorm: norm,
              articleId: { $ne: articleId },
              wpStatus: { $nin: ['trash', 'deleted'] },
            })
            .sort({ updatedAt: -1 })
            .limit(20)
            .toArray()
        : Promise.resolve([] as WpPublishDoc[]),
    ]);
    return WpPublishMatchesSchema.parse({
      byArticle: byArticleDocs.map(toPublishDto),
      byKeyword: byKeywordDocs.map(toPublishDto),
    });
  }

  async recordPublish(
    body: RecordWpPublish,
    user: string,
  ): Promise<WpPublishRecord> {
    const site = await this.sites.findOne({ _id: body.siteId });
    if (!site) {
      throw new NotFoundException(`Không tìm thấy website ${body.siteId}`);
    }
    const now = new Date().toISOString();
    const norm = normalizeKeywordKey(body.focusKeyword);
    const existing = await this.publishes.findOne({
      siteId: site._id,
      wpPostId: body.wpPostId,
    });

    if (existing) {
      const nextPublishedAt =
        body.wpPublishedAt !== undefined
          ? body.wpPublishedAt
          : body.wpStatus === 'publish'
            ? existing.wpPublishedAt ?? now
            : existing.wpPublishedAt;
      await this.publishes.updateOne(
        { _id: existing._id },
        {
          $set: {
            siteName: site.name,
            siteUrl: site.siteUrl,
            siteRole: site.role,
            articleId: body.articleId,
            articleTitle: body.articleTitle,
            focusKeyword: body.focusKeyword,
            focusKeywordNorm: norm,
            slug: body.slug,
            wpStatus: body.wpStatus,
            categoryId: body.categoryId,
            categoryName: body.categoryName,
            editUrl: body.editUrl,
            liveUrl: body.liveUrl || existing.liveUrl,
            pushedBy: user || existing.pushedBy,
            updatedAt: now,
            wpPublishedAt: nextPublishedAt,
            lastSyncedAt: now,
          },
        },
      );
      const updated = await this.publishes.findOne({ _id: existing._id });
      if (!updated) throw new NotFoundException('Không cập nhật được bản ghi');
      return toPublishDto(updated);
    }

    const doc: WpPublishDoc = {
      _id: `wpp_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      siteId: site._id,
      siteName: site.name,
      siteUrl: site.siteUrl,
      siteRole: site.role,
      articleId: body.articleId,
      articleTitle: body.articleTitle,
      focusKeyword: body.focusKeyword,
      focusKeywordNorm: norm,
      slug: body.slug,
      wpPostId: body.wpPostId,
      wpStatus: body.wpStatus,
      categoryId: body.categoryId,
      categoryName: body.categoryName,
      editUrl: body.editUrl,
      liveUrl: body.liveUrl,
      pushedBy: user,
      pushedAt: now,
      updatedAt: now,
      wpPublishedAt:
        body.wpPublishedAt ?? (body.wpStatus === 'publish' ? now : null),
      lastSyncedAt: now,
    };
    await this.publishes.insertOne(doc);
    return toPublishDto(doc);
  }

  async syncPublishStatuses(
    body: SyncWpPublishStatus,
  ): Promise<{ updated: number; items: WpPublishRecord[] }> {
    const now = new Date().toISOString();
    const ids: string[] = [];
    for (const item of body.updates) {
      const setFields: Partial<WpPublishDoc> = {
        wpStatus: item.wpStatus,
        lastSyncedAt: now,
      };
      if (item.liveUrl !== undefined) setFields.liveUrl = item.liveUrl;
      if (item.wpPublishedAt !== undefined)
        setFields.wpPublishedAt = item.wpPublishedAt;
      if (item.articleTitle) setFields.articleTitle = item.articleTitle;

      const res = await this.publishes.updateOne(
        { _id: item.id },
        { $set: setFields },
      );
      if (res.matchedCount > 0) ids.push(item.id);
    }
    const refreshed = ids.length
      ? await this.publishes.find({ _id: { $in: ids } }).toArray()
      : [];
    return { updated: ids.length, items: refreshed.map(toPublishDto) };
  }

  async removePublish(id: string): Promise<{ deleted: true; id: string }> {
    const res = await this.publishes.deleteOne({ _id: id });
    if (res.deletedCount === 0) {
      throw new NotFoundException(`Không tìm thấy bản ghi đẩy bài ${id}`);
    }
    return { deleted: true, id };
  }
}

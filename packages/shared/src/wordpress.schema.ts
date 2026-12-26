import { z } from "zod";

export const WpSiteRoleSchema = z.enum(["main", "satellite"]);
export type WpSiteRole = z.infer<typeof WpSiteRoleSchema>;

export const WpPostStatusSchema = z.enum([
  "draft",
  "publish",
  "pending",
  "private",
  "future",
  "trash",
  "deleted",
]);
export type WpPostStatus = z.infer<typeof WpPostStatusSchema>;

export const WpSiteSchema = z.object({
  id: z.string(),
  name: z.string(),
  siteUrl: z.string(),
  role: WpSiteRoleSchema,
  topic: z.string().default(""),
  note: z.string().default(""),
  pluginVersion: z.string().nullable().default(null),
  rankMath: z.boolean().nullable().default(null),
  forceDraft: z.boolean().nullable().default(null),
  defaultCategory: z.number().int().min(0).nullable().default(null),
  lastCheckedAt: z.string().nullable().default(null),
  publishedCount: z.number().int().min(0).default(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WpSite = z.infer<typeof WpSiteSchema>;

export const CreateWpSiteSchema = z.object({
  name: z.string().trim().min(1, "Hãy nhập tên website").max(120),
  siteUrl: z.string().trim().min(4, "Hãy nhập địa chỉ website").max(300),
  role: WpSiteRoleSchema.default("satellite"),
  topic: z.string().trim().max(200).default(""),
  note: z.string().trim().max(500).default(""),
});
export type CreateWpSite = z.infer<typeof CreateWpSiteSchema>;

export const UpdateWpSiteSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  siteUrl: z.string().trim().min(4).max(300).optional(),
  role: WpSiteRoleSchema.optional(),
  topic: z.string().trim().max(200).optional(),
  note: z.string().trim().max(500).optional(),
  pluginVersion: z.string().max(40).nullable().optional(),
  rankMath: z.boolean().nullable().optional(),
  forceDraft: z.boolean().nullable().optional(),
  defaultCategory: z.number().int().min(0).nullable().optional(),
  lastCheckedAt: z.string().nullable().optional(),
});
export type UpdateWpSite = z.infer<typeof UpdateWpSiteSchema>;

export const WpPublishRecordSchema = z.object({
  id: z.string(),
  siteId: z.string(),
  siteName: z.string(),
  siteUrl: z.string(),
  siteRole: WpSiteRoleSchema,
  articleId: z.number().int().positive(),
  articleTitle: z.string(),
  focusKeyword: z.string().default(""),
  slug: z.string().default(""),
  wpPostId: z.number().int().positive(),
  wpStatus: WpPostStatusSchema,
  categoryId: z.number().int().min(0).nullable().default(null),
  categoryName: z.string().default(""),
  editUrl: z.string(),
  liveUrl: z.string().default(""),
  pushedBy: z.string().default(""),
  pushedAt: z.string(),
  updatedAt: z.string(),
  wpPublishedAt: z.string().nullable().default(null),
  lastSyncedAt: z.string().nullable().default(null),
});
export type WpPublishRecord = z.infer<typeof WpPublishRecordSchema>;

export const RecordWpPublishSchema = z.object({
  siteId: z.string().min(1),
  articleId: z.number().int().positive(),
  articleTitle: z.string().trim().min(1).max(300),
  focusKeyword: z.string().trim().max(200).default(""),
  slug: z.string().trim().max(200).default(""),
  wpPostId: z.number().int().positive(),
  wpStatus: WpPostStatusSchema.default("draft"),
  categoryId: z.number().int().min(0).nullable().default(null),
  categoryName: z.string().trim().max(120).default(""),
  editUrl: z.string().trim().min(1).max(500),
  liveUrl: z.string().trim().max(500).default(""),
  wpPublishedAt: z.string().nullable().optional(),
});
export type RecordWpPublish = z.infer<typeof RecordWpPublishSchema>;

export const SyncWpPublishStatusSchema = z.object({
  updates: z
    .array(
      z.object({
        id: z.string().min(1),
        wpStatus: WpPostStatusSchema,
        liveUrl: z.string().max(500).optional(),
        wpPublishedAt: z.string().nullable().optional(),
        articleTitle: z.string().trim().max(300).optional(),
      }),
    )
    .min(1)
    .max(100),
});
export type SyncWpPublishStatus = z.infer<typeof SyncWpPublishStatusSchema>;

export const WpPublishPageSchema = z.object({
  items: z.array(WpPublishRecordSchema),
  total: z.number().int().min(0),
  limit: z.number().int().positive(),
  offset: z.number().int().min(0),
  counts: z.object({
    total: z.number().int().min(0),
    draft: z.number().int().min(0),
    publish: z.number().int().min(0),
    other: z.number().int().min(0),
  }),
});
export type WpPublishPage = z.infer<typeof WpPublishPageSchema>;

export const WpPublishMatchesSchema = z.object({
  byArticle: z.array(WpPublishRecordSchema),
  byKeyword: z.array(WpPublishRecordSchema),
});
export type WpPublishMatches = z.infer<typeof WpPublishMatchesSchema>;

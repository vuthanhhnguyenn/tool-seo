import { z } from "zod";
import { WritingStyleSchema } from "@seo/shared";
import { callBe } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { ArticleDetailSchema } from "./article-contract";

const id = z.string().min(1);
const articleId = z.number().int().positive();
const WritingGroupSchema = z.object({
  id,
  batchId: id,
  snapshotId: id,
  revision: z.number().int().nonnegative(),
  selectedArticleId: articleId.nullable(),
  approvedArticleId: articleId.nullable(),
  approvedVersionId: articleId.nullable(),
  variants: z.array(z.object({
    articleId, voice: WritingStyleSchema.shape.tone, status: z.string(), mode: z.string().nullish(),
  })),
  snapshot: z.object({
    sections: z.array(z.object({ sectionId: id, heading: z.string(), level: z.number() })),
  }).nullish(),
});

export type WritingGroup = z.infer<typeof WritingGroupSchema>;

export const getWritingGroup = (groupId: string) =>
  callBe(WritingGroupSchema, `writing/groups/${encodeURIComponent(groupId)}`);

export const selectWritingVariant = (groupId: string, payload: {
  articleId: number; expectedVersionId: number; expectedRevision: number; confirmUnapprove: boolean;
}) => callBe(WritingGroupSchema, `writing/groups/${encodeURIComponent(groupId)}/select`, jsonBody("POST", payload));

export const approveWritingArticle = (articleId: number, draftVersionId: number | null, expectedRevision?: number) =>
  callBe(ArticleDetailSchema, `writing/articles/${articleId}/approve`, jsonBody("POST", {
    draftVersionId,
    ...(expectedRevision === undefined ? {} : { expectedRevision }),
  }));

export function groupedArticleUrl(articleId: number, groupId: string, anchor?: {
  sectionId: string; offset: number;
} | null) {
  const query = new URLSearchParams({ group: groupId });
  if (anchor) {
    query.set("section", anchor.sectionId);
    query.set("offset", String(Math.round(anchor.offset)));
  }
  return `/writing/${articleId}?${query}`;
}

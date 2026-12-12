import { ArticleCreateSchema, ArticleDetailSchema as SharedDetail, ArticleStatusSchema, ArticleSummarySchema } from "@seo/shared";

// Bridge the new writer fields until @seo/shared ships the matching contract.
export const ARTICLE_TYPES = [
  { value: "blog", label: "Bài blog" },
  { value: "product", label: "Trang sản phẩm" },
] as const;

export type PageType = typeof ARTICLE_TYPES[number]["value"];
export type ArticleDetail = ReturnType<typeof SharedDetail.parse> & { researchMode?: boolean };

export const WritingSummarySchema = ArticleSummarySchema.extend({
  status: ArticleStatusSchema.or(ArticleSummarySchema.shape.focusKeyword),
});

function parseDetail(raw: unknown): ArticleDetail {
  if (!raw || typeof raw !== "object") return SharedDetail.parse(raw);
  const legacyResearch = "pageType" in raw && raw.pageType === "research";
  const researchMode = "researchMode" in raw && typeof raw.researchMode === "boolean" ? raw.researchMode : legacyResearch;
  const detail = SharedDetail.parse(legacyResearch ? { ...raw, pageType: "blog", researchMode } : raw);
  return { ...detail, researchMode };
}

export const ArticleDetailSchema = {
  parse: parseDetail,
  safeParse(raw: unknown) {
    try {
      return { success: true as const, data: parseDetail(raw) };
    } catch (error) {
      return { success: false as const, error };
    }
  },
};

export function parseArticleCreate(input: Parameters<typeof ArticleCreateSchema.safeParse>[0], researchMode: boolean) {
  const parsed = ArticleCreateSchema.safeParse(input);
  return parsed.success ? { ...parsed, data: { ...parsed.data, researchMode } } : parsed;
}

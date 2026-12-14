import { z } from "zod";
import { ArticleCreateSchema, ArticleDetailSchema as SharedDetail, ArticleStatusSchema, ArticleSummarySchema } from "@seo/shared";

export type SourceHeading = { level: 2 | 3; text: string };
export type SourceSnapshot = { title: string; metaDescription: string; slug: string; wordCount: number; headings: SourceHeading[]; fetchedAt: string };

/** TODO: remove this compatibility layer once @seo/shared exports rewrite/source fields. */
export const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value.trim());
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
  } catch {
    return false;
  }
};

export function splitAngleLabel(angle: string | null | undefined): { label: "Giữ" | "Sửa" | "Mới" | null; text: string } {
  const value = angle?.trim() ?? "";
  const match = value.match(/^(Giữ|Sửa|Mới)\s*[:\-–—]\s*(.*)$/i);
  if (!match) return { label: null, text: value };
  const label = match[1][0].toUpperCase() + match[1].slice(1).toLowerCase() as "Giữ" | "Sửa" | "Mới";
  return { label, text: match[2].trim() };
}

export function suggestedKeywordFromTitle(title: string): string {
  return title.split(/[|\-–—]/, 1)[0].trim().split(/\s+/).filter(Boolean).slice(0, 6).join(" ").toLowerCase();
}

// Bridge the new writer fields until @seo/shared ships the matching contract.
export const ARTICLE_TYPES = [
  { value: "blog", label: "Bài blog" },
  { value: "product", label: "Trang sản phẩm" },
  { value: "rewrite", label: "Viết lại bài cũ", description: "Dán link bài đã đăng. AI đọc, tra thêm, lập dàn ý mới để bạn chỉnh rồi viết lại." },
] as const;

export type PageType = typeof ARTICLE_TYPES[number]["value"];
export type ArticleDetail = (ReturnType<typeof SharedDetail.parse> & { pageType: PageType; sourceUrl: string | null; source: SourceSnapshot | null }) & {
  researchMode?: boolean;
  variantGroupId?: string;
  mode?: "mock";
  draftSectionIds?: (string | undefined)[];
};

const GroupedDetailFields = z.object({
  variantGroupId: z.string().min(1).nullish(),
  mode: z.unknown().optional(),
  draft: z.object({ mode: z.unknown().optional(), draft: z.object({
    mode: z.unknown().optional(),
    sections: z.array(z.object({ sectionId: z.string().min(1).optional() })),
  }) }).nullish(),
});

export const WritingSummarySchema = ArticleSummarySchema.extend({
  status: ArticleStatusSchema.or(ArticleSummarySchema.shape.focusKeyword),
});

function parseDetail(raw: unknown): ArticleDetail {
  if (!raw || typeof raw !== "object") return SharedDetail.parse(raw);
  const legacyResearch = "pageType" in raw && raw.pageType === "research";
  const researchMode = "researchMode" in raw && typeof raw.researchMode === "boolean" ? raw.researchMode : legacyResearch;
  const input = legacyResearch ? { ...raw, pageType: "blog", researchMode } : raw;
  const rewriteCompat = typeof input === "object" && input !== null && (input as { pageType?: unknown }).pageType === "rewrite";
  const detail = SharedDetail.parse(rewriteCompat ? { ...input, pageType: "blog" } : input);
  const grouped = GroupedDetailFields.safeParse(input);
  const grouping = grouped.success ? grouped.data : undefined;
  const mock = [grouping?.mode, grouping?.draft?.mode, grouping?.draft?.draft.mode].includes("mock");
  return { ...detail, variantGroupId: grouping?.variantGroupId ?? undefined,
    ...(mock ? { mode: "mock" as const } : {}),
    draftSectionIds: grouping?.draft?.draft.sections.map(({ sectionId }) => sectionId),
    ...(rewriteCompat ? { pageType: "rewrite" } : {}), sourceUrl: (input as { sourceUrl?: string | null }).sourceUrl ?? null, source: ((input as { source?: SourceSnapshot | null }).source ?? null), researchMode } as ArticleDetail;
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

export function parseArticleCreate(input: Record<string, unknown> & { pageType?: PageType; sourceUrl?: string | null }, researchMode: boolean) {
  const pageType = input.pageType ?? "blog";
  if (pageType === "rewrite" && input.sourceUrl !== undefined && (!input.sourceUrl || !isHttpUrl(input.sourceUrl))) return { success: false as const, error: new Error("Cần nhập link http/https hợp lệ của bài cần viết lại") };
  const parsed = ArticleCreateSchema.safeParse(pageType === "rewrite" ? { ...input, pageType: "blog" } : input);
  return parsed.success ? { ...parsed, data: { ...parsed.data, pageType, sourceUrl: input.sourceUrl ?? null, researchMode } } : parsed;
}

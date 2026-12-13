import {
  effective,
  type CandidateDecision,
  type CandidateSource,
  type CompetitorRunStatus,
  type CompetitorWorkspace,
  type ConsensusState,
  type ContentType,
  type Intent,
  type PageClassificationDto,
  type PageKind,
  type RecommendationLabel,
  type ReferenceOutlineDto,
  type ReferenceOutlineGroup,
  type ReferenceOutlineOption,
  type ReviewCallDto,
  type ReviewRoundStatus,
  type ReviewVerdict,
} from "@seo/shared";

export const OUTLINE_GROUP_LABELS: Record<ReferenceOutlineGroup, string> = {
  mandatory: "Mục bắt buộc (nhiều đối thủ có)",
  opportunity: "Cơ hội khác biệt (Hupuna)",
  faq: "Câu hỏi thường gặp (FAQ)",
};

export const PAGE_KIND_LABELS: Record<PageKind, string> = {
  product: "Trang sản phẩm",
  category: "Danh mục / Listing",
  marketplace: "Sàn TMĐT",
  news_blog: "Tin tức / Blog / Hướng dẫn",
  forum_ugc: "Diễn đàn / UGC",
  corporate_home: "Doanh nghiệp / Trang chủ",
  irrelevant: "Không liên quan",
  unknown: "Chưa xác định",
};

export const INTENT_LABELS: Record<Intent, string> = {
  informational: "Tìm hiểu (Informational)",
  commercial: "So sánh / Tham khảo (Commercial)",
  transactional: "Mua hàng (Transactional)",
  navigational: "Điều hướng (Navigational)",
};

export const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  blog: "Bài blog / Hướng dẫn",
  product_page: "Trang sản phẩm",
  category_page: "Trang danh mục",
  none: "Không nên tạo",
};

export const RECOMMENDATION_LABELS: Record<RecommendationLabel, string> = {
  nen_viet: "Nên viết",
  can_nhac: "Cân nhắc",
  loai: "Loại",
};

export const CONSENSUS_LABELS: Record<ConsensusState, string> = {
  consensus: "Đồng thuận đa AI",
  majority: "Đa số đồng thuận",
  disagreement: "AI bất đồng",
  single: "Một AI (partial)",
  none: "Chưa có AI",
};

export const VERDICT_LABELS: Record<ReviewVerdict, string> = {
  fit: "Phù hợp",
  not_fit: "Không phù hợp",
  unsure: "Chưa chắc",
};

export const DECISION_LABELS: Record<CandidateDecision, string> = {
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  rejected: "Đã loại",
};

export const SOURCE_LABELS: Record<CandidateSource, string> = {
  seed: "Từ khóa gốc",
  serp_title: "Tiêu đề SERP",
  serp_snippet: "Mô tả SERP",
  paa: "PAA",
  related: "Liên quan",
  page_title: "Title trang",
  page_h1: "H1",
  page_h2: "H2",
  page_h3: "H3",
  dataforseo: "DataForSEO",
  manual: "Nhập tay",
};

export const RUN_STATUS_LABELS: Record<CompetitorRunStatus, string> = {
  queued: "Đang xếp hàng",
  serp_loading: "Đang lấy SERP",
  sitemap_loading: "Đang đọc sitemap đối thủ",
  domain_loading: "Đang tra cứu domain",
  awaiting_selection: "Chờ phân tích",
  crawling: "Đang crawl trang con đối thủ",
  analyzing: "Đang phân loại & trích xuất từ khóa",
  done: "Hoàn tất",
  partial: "Hoàn tất một phần",
  failed: "Thất bại",
};

export const ROUND_STATUS_LABELS: Record<ReviewRoundStatus, string> = {
  queued: "Chờ chạy",
  running: "Đang chạy",
  done: "Hoàn tất",
  partial: "Hoàn tất một phần",
  failed: "Thất bại",
};

export const CALL_STATUS_LABELS: Record<ReviewCallDto["status"], string> = {
  ok: "Đạt",
  failed: "Lỗi",
  invalid: "Không hợp lệ",
};

export function countPagesByKind(
  classifications: PageClassificationDto[],
): Record<PageKind, number> {
  const counts: Record<PageKind, number> = {
    product: 0,
    category: 0,
    marketplace: 0,
    news_blog: 0,
    forum_ugc: 0,
    corporate_home: 0,
    irrelevant: 0,
    unknown: 0,
  };
  for (const cls of classifications) {
    counts[effective(cls.kind)]++;
  }
  return counts;
}

export type CompetitorFilter = {
  kind: PageKind | "all";
  intent: Intent | "all";
  hideIrrelevant: boolean;
};

export function filterCompetitorItems(
  workspace: CompetitorWorkspace,
  filter: CompetitorFilter,
) {
  const pageByUrl = new Map(workspace.pages.map((p) => [p.url, p]));
  const clsByPageId = new Map(
    workspace.classifications.map((c) => [c.pageId, c]),
  );

  return workspace.serpResults
    .map((serp) => {
      const page = pageByUrl.get(serp.url) ?? null;
      const cls = page ? (clsByPageId.get(page.id) ?? null) : null;
      const kind: PageKind = cls ? effective(cls.kind) : "unknown";
      const intent: Intent | null = cls ? effective(cls.intent) : null;
      return { serp, page, cls, kind, intent };
    })
    .filter((item) => {
      if (filter.hideIrrelevant && item.kind === "irrelevant") return false;
      if (filter.kind !== "all" && item.kind !== filter.kind) return false;
      if (filter.intent !== "all" && item.intent !== filter.intent) return false;
      return true;
    });
}

/** Parses pasted lines: `keyword` or `keyword, 1200` or `keyword\t1200`. */
export function parseManualKeywordLines(
  raw: string,
): { keyword: string; volume: number | null }[] {
  return raw
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^(.+?)[\t,;]\s*(\d[\d.,]*)\s*$/u);
      if (match) {
        const keyword = match[1].trim();
        const digits = match[2].replace(/[.,]/g, "");
        const vol = Number.parseInt(digits, 10);
        return {
          keyword,
          volume: Number.isFinite(vol) && vol >= 0 ? vol : null,
        };
      }
      return { keyword: line, volume: null };
    })
    .filter((item) => item.keyword.length > 0);
}

export function normalizeOutlineOptions(
  dto: ReferenceOutlineDto,
): ReferenceOutlineOption[] {
  const opts = dto.outline.options;
  if (opts && opts.length > 0) return opts;
  return [
    {
      id: "opt-1",
      contentType: dto.outline.recommendedContentType,
      angle: "Phương án đề xuất chính",
      targetAudience: "Khách hàng tìm kiếm từ khóa mục tiêu",
      summary: dto.outline.summary,
      titleOptions: [dto.outline.suggestedH1],
      suggestedH1: dto.outline.suggestedH1,
      sections: dto.outline.sections,
    },
  ];
}

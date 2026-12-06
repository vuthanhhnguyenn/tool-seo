import type {
  CompetitorPageDto,
  CompetitorSectionDto,
  CompetitorSectionTag,
  SerpDiscoveryItem,
} from "@seo/shared";

type HeadingGroupInput = {
  pages: Pick<
    CompetitorPageDto,
    "id" | "url" | "domain" | "title" | "position" | "h1" | "crawlError"
  >[];
  sections: Pick<
    CompetitorSectionDto,
    "pageId" | "tag" | "text" | "position"
  >[];
  serpResults: Pick<SerpDiscoveryItem, "url" | "position">[];
};

export type GroupedCompetitorHeading = {
  pageId: number;
  tag: CompetitorSectionTag;
  text: string;
  headingPosition: number;
  rank: number | null;
  domain: string;
  sourceUrl: string;
};

export function groupCompetitorHeadings({
  pages,
  sections,
  serpResults,
}: HeadingGroupInput): Record<CompetitorSectionTag, GroupedCompetitorHeading[]> {
  const pageById = new Map(pages.map((page) => [page.id, page]));
  const rankByUrl = new Map(serpResults.map((item) => [item.url, item.position]));
  const groups: Record<CompetitorSectionTag, GroupedCompetitorHeading[]> = {
    h1: [],
    h2: [],
    h3: [],
  };
  const pagesWithH1 = new Set<number>();

  for (const section of sections) {
    const page = pageById.get(section.pageId);
    if (!page || page.crawlError) continue;

    if (section.tag === "h1") pagesWithH1.add(page.id);
    groups[section.tag].push({
      pageId: page.id,
      tag: section.tag,
      text: section.text,
      headingPosition: section.position,
      rank: page.position ?? rankByUrl.get(page.url) ?? null,
      domain: page.domain,
      sourceUrl: page.url,
    });
  }

  for (const page of pages) {
    if (!page.h1 || page.crawlError || pagesWithH1.has(page.id)) continue;
    groups.h1.push({
      pageId: page.id,
      tag: "h1",
      text: page.h1,
      headingPosition: -1,
      rank: page.position ?? rankByUrl.get(page.url) ?? null,
      domain: page.domain,
      sourceUrl: page.url,
    });
  }

  for (const group of Object.values(groups)) {
    group.sort(
      (left, right) =>
        (left.rank ?? Number.MAX_SAFE_INTEGER) -
          (right.rank ?? Number.MAX_SAFE_INTEGER) ||
        left.headingPosition - right.headingPosition,
    );
  }

  return groups;
}

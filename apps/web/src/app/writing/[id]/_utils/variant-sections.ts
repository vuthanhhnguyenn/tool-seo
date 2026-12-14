import type { ArticleDetail } from "../../_utils/article-contract";

type SnapshotSection = { sectionId: string; heading: string; level: number };

export function groupedSections(detail: ArticleDetail | null, snapshot: readonly SnapshotSection[] = detail?.outline?.snapshot?.sections ?? []) {
  const sections = detail?.draft?.draft.sections ?? [];
  return sections.map((section, index) => {
    const explicit = detail?.draftSectionIds?.[index];
    const match = (candidate: { heading: string; level: number }) => candidate.heading === section.heading && candidate.level === section.level;
    const candidates = snapshot.filter(match);
    const sectionId = explicit ?? (candidates.length === 1 && sections.filter(match).length === 1 ? candidates[0].sectionId : undefined);
    return { ...section, sectionId };
  });
}

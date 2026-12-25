import type { ArticleDetail } from "@seo/shared";

/** The article in separate texts, without the keyword itself: a mistyped keyword the AI copied would vouch for itself. */
export function articleTexts(detail: Pick<ArticleDetail, "focusKeyword" | "draft" | "outline">): string[] {
  const draft = detail.draft?.draft;
  const outline = detail.outline?.outline;
  const texts = draft
    ? [draft.title, draft.h1 ?? "", draft.meta, draft.intro, ...draft.sections.map((s) => `${s.heading} . ${s.text}`)]
    : outline ? [...outline.titles, outline.h1 ?? "", outline.meta, ...outline.sections.map((s) => `${s.heading} . ${s.angle}`)] : [];
  const keyword = detail.focusKeyword.normalize("NFC").trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  return keyword ? texts.map((text) => text.normalize("NFC").replace(new RegExp(keyword, "giu"), " . ")) : texts;
}

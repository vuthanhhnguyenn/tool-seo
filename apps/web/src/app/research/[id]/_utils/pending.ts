// Keyword edits shown at once, before the BE has saved them and the run is read again.
import type { KeywordEdit, RunDetailDto } from "@seo/shared";

export type PendingEdits = Record<number, KeywordEdit>;

/** The keyword id of `research/keywords/:id`, or null for any other path. */
export function keywordId(path: string): number | null {
  const m = /^research\/keywords\/(\d+)$/.exec(path);
  return m ? Number(m[1]) : null;
}

/** The run as it will look once the pending status changes are saved. */
export function withPending(detail: RunDetailDto, pending: PendingEdits): RunDetailDto {
  if (Object.keys(pending).length === 0) return detail;
  return {
    ...detail,
    keywords: detail.keywords.map((k) => {
      const status = pending[k.id]?.status;
      return status ? { ...k, status: { ...k.status, edited: status } } : k;
    }),
  };
}

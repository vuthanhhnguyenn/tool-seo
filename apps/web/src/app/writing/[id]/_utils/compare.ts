export function peerIndex(ids: readonly string[], sectionId: string): number {
  return ids.indexOf(sectionId);
}

export async function afterCompareSave(
  flush: () => Promise<boolean>,
  action: () => void | Promise<void>,
): Promise<boolean> {
  if (!(await flush())) return false;
  await action();
  return true;
}


export type ReadingAnchor = { sectionId: string; offset: number };
type SectionPosition = { sectionId: string; top: number };

/** Sections are in reading order, with viewport-relative positions. */
export function readingAnchor(sections: readonly SectionPosition[], toolbarBottom: number): ReadingAnchor | null {
  const section = sections.findLast(({ top }) => top <= toolbarBottom) ?? sections[0];
  return section ? { sectionId: section.sectionId, offset: section.top - toolbarBottom } : null;
}

export function restoredScrollTop(
  sections: readonly SectionPosition[],
  anchor: ReadingAnchor,
  toolbarBottom: number,
  scrollTop: number,
): number | null {
  const section = sections.find(({ sectionId }) => sectionId === anchor.sectionId);
  return section ? Math.max(0, scrollTop + section.top - toolbarBottom - anchor.offset) : null;
}

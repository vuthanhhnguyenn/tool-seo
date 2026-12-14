/** The available writing area in CSS pixels, after the app navigation and page padding. */
export function readingLayout(width: number, needsReview: boolean) {
  return { toc: width >= 1280, rail: width >= 1024 && needsReview };
}

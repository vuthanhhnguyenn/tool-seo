export type OutlineSection = {
  heading: string;
  level: 2 | 3;
  goal: string;
  secondary: string[];
  sourceIds: string[];
  targetWords: number;
  /** ids of competitor "must have" ideas this section covers (OL-07) */
  covers?: string[];
  /** section competitors do not have (OL-08) */
  differentiator?: boolean;
};

export type Outline = {
  titles: [string, string, string];
  meta: string;
  slug: string;
  focusKeyword: string;
  sections: OutlineSection[];
  faq: string[];
};

export type SourceRecord = {
  id: string;
  text: string;
  /** company source: catalog, internal document, company website */
  internal?: boolean;
  /** must never reach published content (G-10) */
  confidential?: boolean;
};

/** What step 10 is given besides the sources (results of steps 7-9). */
export type OutlineBrief = {
  intent: 'informational' | 'commercial' | 'transactional' | 'navigational';
  pageType: 'blog' | 'product';
  requiredIdeas: { id: string; text: string }[];
  paa: string[];
  secondaryKeywords: string[];
  competitorWordCounts: number[];
  usedFocusKeywords: { keyword: string; url: string }[];
  /** headings the user wrote or edited; AI must keep them (G-07) */
  lockedHeadings: string[];
  hasContactChannel: boolean;
};

export type OutlineCheckInput = {
  outline: Outline;
  brief: OutlineBrief;
  sources: SourceRecord[];
};

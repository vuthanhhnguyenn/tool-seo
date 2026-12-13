export type Intent =
  'informational' | 'commercial' | 'transactional' | 'navigational';

export type OutlineSection = {
  heading: string;
  level: 2 | 3;
  /**
   * One sentence: the question this section answers for the reader. Replaces `goal`.
   * Optional only so the competitor reference-outline adapter can still map its
   * legacy sections; rules read it via the shared schema, which always fills it.
   */
  angle?: string;
  /** Short ideas the section must cover, 2 to 5 (OL-14). */
  mustCover?: string[];
  secondary: string[];
  /** LSI and semantic phrases assigned to this section, at most 8, each to exactly one section. */
  terms?: string[];
  /** Level-3 information this section needs (price, policies...) but the user has not given. */
  needsData?: string[];
  targetWords: number;
  /** ids of competitor "must have" ideas this section covers (OL-07) */
  covers?: string[];
  /** section competitors do not have (OL-08) */
  differentiator?: boolean;
  /** doan (paragraphs, default), bang (table), danh_sach (list) or cac_buoc (steps). */
  format?: 'doan' | 'bang' | 'danh_sach' | 'cac_buoc';
  /** The intent this section serves; only set when the article has several (OL-27). */
  intent?: Intent;
  /** Legacy, unread: v1 outlines and the competitor adapter still carry them. */
  goal?: string;
  sourceIds?: string[];
};

export type Outline = {
  titles: [string, string, string];
  meta: string;
  slug: string;
  focusKeyword: string;
  sections: OutlineSection[];
  faq: string[];
  /** Who reads the article and where they are in their decision. */
  reader?: string;
  /** What the reader can do or decide after reading. */
  articleGoal?: string;
  /** Entities and attributes the article must mention (OL-23). */
  entities?: string[];
};

/** One keyword of the article's keyword set, with where it came from. */
export type KeywordItem = {
  keyword: string;
  source: 'seed' | 'paa' | 'suggest' | 'competitor' | 'heading' | 'ai' | 'user';
  volume: number | null;
};

/** What step 10 is given besides the keyword set (results of steps 7-9). */
export type OutlineBrief = {
  intent: Intent;
  /** All chosen intents, main first; absent or one item means just `intent` (OL-27). */
  intents?: Intent[];
  /** blocks: one run of sections per intent, main first; mixed: any order (OL-27). */
  intentLayout?: 'blocks' | 'mixed';
  pageType: 'blog' | 'product' | 'research';
  requiredIdeas: { id: string; text: string }[];
  paa: string[];
  secondaryKeywords: string[];
  competitorWordCounts: number[];
  usedFocusKeywords: { keyword: string; url: string }[];
  /** headings the user wrote or edited; AI must keep them (G-07) */
  lockedHeadings: string[];
  hasContactChannel: boolean;
  /** The article's keyword set; OL-24 reads the long-tail group. */
  keywordSet: {
    longTail: KeywordItem[];
    lsi: KeywordItem[];
    semantic: KeywordItem[];
  };
  /** H2/H3 headings of the top pages, for the planner. */
  competitorHeadings: string[];
  /** "Thông tin của Hupuna cho bài này", carried by the brief for the planner. */
  facts: string;
};

export type OutlineCheckInput = {
  outline: Outline;
  brief: OutlineBrief;
  /** "Thông tin của Hupuna cho bài này" plus company info; the only allowed level-3 facts (G-01). */
  facts: string;
  /** The reference catalog text of the article's product group. */
  catalogText: string;
};

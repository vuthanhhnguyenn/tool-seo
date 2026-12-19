import type { PostHeading } from '../catalog/post-headings';
import type { IndexSpec } from './indexes';

/** Collections shared by every module. Each module keeps its own collections.ts. */
export const CORE = {
  demoRuns: 'demo_runs',
  aiCalls: 'ai_calls',
  products: 'products',
  productGroups: 'product_groups',
  sitePosts: 'site_posts',
  settings: 'settings',
  serpCache: 'serp_cache',
} as const;

export type DemoRunDoc = {
  _id: number;
  jobId: string;
  startedBy: string;
  createdAt: string;
};

/** ME-06: one document per AI call attempt, success or not. */
export type AiCallDoc = {
  researchRunId?: number;
  parseRetry?: number;
  _id: number;
  task: string;
  model: string;
  promptVersion: string;
  ruleSetVersion: string | null;
  input: string;
  output: string | null;
  ok: boolean;
  error: string | null;
  durationMs?: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  createdAt: string;
};

export type ProductDoc = {
  _id: number;
  name: string;
  url: string;
  groupIds: number[];
  attributes: { name: string; values: string[] }[];
  description: string;
  noindex?: boolean;
  price?: string;
  shortDescription?: string;
  focusKeyword?: string;
  syncedAt: string;
};

export type ProductGroupDoc = {
  _id: number;
  parentId: number;
  name: string;
  count: number;
};

export type SitePostDoc = {
  _id: number;
  type: 'post' | 'page';
  title: string;
  url: string;
  summary?: string;
  headings?: PostHeading[];
  syncedAt: string;
};

export type SettingDoc = {
  _id: string;
  value: unknown;
};

/** Search results per keyword, kept 30 days so a keyword is paid for once. */
export type SerpCacheDoc = {
  _id: string;
  results: { url: string; title: string; snippet: string; position: number }[];
  fetchedAt: string;
};

/** Only what the repositories filter or sort on; keys are looked up by `_id`. */
export const CORE_INDEXES: IndexSpec[] = [
  { collection: CORE.aiCalls, key: { task: 1, createdAt: -1 } },
];

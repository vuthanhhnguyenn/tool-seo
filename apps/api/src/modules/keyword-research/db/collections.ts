// Collections of keyword research. Only this module's owner edits this file.
import type {
  ClusterTarget,
  Editable,
  Intent,
  KeywordSource,
  KeywordStatus,
  RunStatus,
  SerpState,
} from '@seo/shared';
import type { IndexSpec } from '../../../core/db/indexes';

export const KEYWORD = {
  runs: 'research_runs',
  keywords: 'keywords',
  clusters: 'clusters',
} as const;

export type RunRow = {
  id: number;
  seeds: string[];
  groupId: number;
  status: RunStatus;
  budget: number;
  auto: boolean;
  newProduct: boolean;
  notes: string[];
  error: string | null;
  startedBy: string;
  createdAt: string;
  progress: number;
  progressLabel: string | null;
  /** Missing on runs made before it was kept. */
  log?: { at: string; label: string }[];
  /** Last sign of life of the job working on the run. */
  aliveAt?: string;
};

export type KeywordRow = {
  id: number;
  runId: number;
  text: string;
  source: KeywordSource;
  status: Editable<KeywordStatus>;
  groupId: Editable<number | null>;
  clusterId: Editable<number | null>;
  location: Editable<string | null>;
  dropReason: string | null;
  confidence: number | null;
  relevance: number | null;
  reason: string | null;
  volume: number | null;
  serpState: SerpState;
  seenIn: ('google' | 'ddg')[];
  doubtful: boolean;
  suggestion: 'keep' | 'drop' | null;
};

export type ClusterRow = {
  id: number;
  runId: number;
  name: Editable<string>;
  headKeywordId: Editable<number>;
  intent: Editable<Intent | null>;
  reason: string;
  evidence: string[];
  ownPosition: number | null;
  flagged: boolean;
  /** The page this cluster is written for; absent until the keyword map runs. */
  target?: Editable<ClusterTarget> | null;
};

/** Only what the repository filters on; rows are looked up by `_id`. */
export const KEYWORD_INDEXES: IndexSpec[] = [
  { collection: KEYWORD.keywords, key: { runId: 1 } },
  { collection: KEYWORD.clusters, key: { runId: 1 } },
];

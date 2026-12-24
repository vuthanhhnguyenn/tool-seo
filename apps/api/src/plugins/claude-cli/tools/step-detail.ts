import type { ClaudeStep } from '@seo/shared';

type Json = Record<string, unknown>;
const obj = (value: unknown): Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : {};
const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';
const texts = (value: unknown): string =>
  Array.isArray(value) ? value.filter((v) => text(v)).join(', ') : '';
const short = (value: string) =>
  value.length > 90 ? `${value.slice(0, 89).trimEnd()}…` : value;

const BUSY = ['collecting', 'filtering', 'searching', 'clustering'];
const STARTS_KEYWORD_RUN = [
  'research_create',
  'research_rerun',
  'research_assign',
  'research_resume',
];

/** What a call is about, from what Claude sent: the keyword, the search, the number. */
export function subjectOf(input: unknown): string | undefined {
  const sent = obj(input);
  const body = obj(sent.body);
  for (const from of [body, sent]) {
    const named =
      texts(from.seeds) ||
      texts(from.queries) ||
      text(from.focusKeyword) ||
      text(from.keyword) ||
      text(from.query) ||
      text(from.q) ||
      text(from.domain) ||
      text(from.url);
    if (named) return short(named);
  }
  return typeof sent.id === 'number' ? `Số ${sent.id}` : undefined;
}

/** One short line on what came back, and the run that now goes on by itself. */
export function outcomeOf(
  action: string,
  input: unknown,
  data: unknown,
): Pick<ClaudeStep, 'detail' | 'run'> {
  const got = obj(data);
  const id = Number(obj(input).id);
  const jobId = text(got.jobId) || undefined;

  if (STARTS_KEYWORD_RUN.includes(action) && jobId) {
    const runId = Number(got.runId) || id;
    return {
      detail: [subjectOf(obj(input).body), `lượt ${runId}`]
        .filter(Boolean)
        .join(', '),
      run: { type: 'keywords', id: runId },
    };
  }
  if (action.startsWith('competitors_') && jobId && id)
    return {
      detail: `Lượt ${id}`,
      run: { type: 'competitors', id, jobId },
    };
  if (got.similarRunId)
    return { detail: `Đã có lượt ${Number(got.similarRunId)} gần giống` };

  if (action === 'research_get') {
    const run = obj(got.run);
    const name = short(texts(run.seeds));
    const state = BUSY.includes(text(run.status))
      ? `đang chạy ${Number(run.progress) || 0}%`
      : `${count(got.keywords)} từ khóa, ${count(got.clusters)} cụm`;
    return { detail: `Lượt ${id}${name && ` "${name}"`}: ${state}` };
  }
  if (action === 'jobs_get') {
    const state = text(got.state);
    if (state === 'completed') return { detail: 'Đã xong' };
    if (state === 'failed') return { detail: 'Bị lỗi' };
    return {
      detail: [text(got.label), `${Number(got.progress) || 0}%`]
        .filter(Boolean)
        .join(', '),
    };
  }

  const subject = subjectOf(input);
  const found = Array.isArray(data)
    ? data.length
    : typeof got.total === 'number'
      ? got.total
      : Array.isArray(got.items)
        ? got.items.length
        : null;
  const name = text(got.focusKeyword) || text(got.title) || text(got.name);
  const detail = [
    name ? short(name) : subject,
    found === null ? '' : `${found.toLocaleString('vi-VN')} mục`,
  ]
    .filter(Boolean)
    .join(': ');
  return detail ? { detail } : {};
}

const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);

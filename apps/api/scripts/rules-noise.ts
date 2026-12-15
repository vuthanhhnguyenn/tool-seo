import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ArticleCheckRequestSchema, OutlineSchema } from '@seo/shared';
import { MongoClient } from 'mongodb';
import type { ArticleCheckInput } from '../src/core/rules/article/structure.rules';
import { loadRuleConfig } from '../src/core/rules/config/rule-config';
import { runRules } from '../src/core/rules/engine/runner';
import type { Finding } from '../src/core/rules/engine/types';
import { articleRules } from '../src/core/rules/rule-sets';
import { forRules } from '../src/core/rules/rules.controller';

type Article = {
  _id: number;
  facts?: string;
  draft_version_id: number | null;
  outline_version_id?: number | null;
};
type DraftVersion = { content: { draft: unknown; links?: unknown; faq?: unknown; generationMode?: string } };
type OutlineVersion = { content: { outline: unknown; brief?: { keywordSet?: { longTail?: { keyword: string }[] } } } };
type Result = { articleId: number; findings: Finding[] };

export function inputFrom(
  article: Pick<Article, 'facts'>,
  draftVersion: DraftVersion,
  outlineVersion: OutlineVersion | null,
): ArticleCheckInput {
  const { draft, links, faq } = draftVersion.content;
  const outline = outlineVersion ? forRules(OutlineSchema.parse(outlineVersion.content.outline)) : undefined;
  const req = ArticleCheckRequestSchema.parse({ draft, links, faq });
  return {
    draft: req.draft,
    outline,
    facts: article.facts ?? '',
    catalogText: '',
    terms: outline?.sections.map((s) => s.terms ?? []) ?? [],
    longTail: outlineVersion?.content.brief?.keywordSet?.longTail?.map((k) => k.keyword) ?? [],
    links: req.links,
    faq: req.faq,
    competitorTexts: [],
  };
}

export function summarize(results: Result[]) {
  const summary = new Map<string, { articles: Set<number>; occurrences: number; quote: string }>();
  for (const { articleId, findings } of results) {
    for (const { ruleId, quote } of findings) {
      const row = summary.get(ruleId) ?? { articles: new Set<number>(), occurrences: 0, quote: '' };
      row.articles.add(articleId);
      row.occurrences++;
      row.quote ||= quote ?? '';
      summary.set(ruleId, row);
    }
  }
  return [...summary].map(([ruleId, row]) => ({
    ruleId, articles: row.articles.size, occurrences: row.occurrences, quote: row.quote,
  })).sort((a, b) => b.occurrences - a.occurrences || a.ruleId.localeCompare(b.ruleId));
}

function markdownCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\s*\r?\n\s*/g, ' ');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const limit = args.length === 0 ? 10 : Number(args[1]);
  if ((args.length !== 0 && (args.length !== 2 || args[0] !== '--limit')) ||
      !Number.isSafeInteger(limit) || limit < 1) {
    console.error('Cách dùng: npm run rules:noise -w @seo/api -- --limit 10');
    process.exitCode = 1;
    return;
  }
  if (existsSync('.env')) process.loadEnvFile();
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Thiếu MONGODB_URI trong môi trường hoặc apps/api/.env');
    process.exitCode = 1;
    return;
  }
  const client = new MongoClient(uri);
  const results: (Result & { draftVersionId: number })[] = [];
  const cfg = loadRuleConfig();
  try {
    const db = client.db(process.env.MONGODB_DB || 'seo');
    const versions = db.collection<{ _id: number; content: unknown }>('writer_versions');
    const articles = db.collection<Article>('writer_articles')
      .find({ draft_version_id: { $exists: true, $ne: null } })
      .sort({ updated_at: -1, _id: -1 });
    for await (const article of articles) {
      if (article.draft_version_id == null) continue;
      const draftVersion = await versions.findOne<DraftVersion>({ _id: article.draft_version_id });
      if (!draftVersion || draftVersion.content.generationMode === 'mock') continue;
      const outlineVersion = article.outline_version_id == null ? null
        : await versions.findOne<OutlineVersion>({ _id: article.outline_version_id });
      const { findings } = await runRules(articleRules, inputFrom(article, draftVersion, outlineVersion), cfg);
      results.push({ articleId: article._id, draftVersionId: article.draft_version_id, findings });
      if (results.length === limit) break;
    }
  } finally {
    await client.close();
  }
  const date = new Date().toISOString().slice(0, 10);
  const lines = [
    `# Nhiễu bộ luật – ${date}`, '',
    'Chỉ chạy luật code. Không nạp catalog hoặc nội dung đối thủ, nên kết quả các luật dùng nguồn có thể khác khi chấm bài thật.',
    '', `Đã chấm ${results.length} bài.`, '',
    '| Rule ID | Số bài có | Tổng số lần | Ví dụ quote đầu tiên |',
    '| --- | ---: | ---: | --- |',
    ...summarize(results).map(({ ruleId, articles, occurrences, quote }) =>
      `| ${ruleId} | ${articles} | ${occurrences} | ${markdownCell(quote)} |`),
    '', '| Bài | Bản nháp | Cảnh báo W |',
    '| ---: | ---: | ---: |',
    ...results.map(({ articleId, draftVersionId, findings }) =>
      `| ${articleId} | ${draftVersionId} | ${findings.filter((f) => f.level === 'W').length} |`),
  ];
  const directory = resolve(__dirname, '../../../reports');
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, `rules-noise-${date}.md`);
  const report = lines.join('\n') + '\n';
  writeFileSync(path, report, 'utf8');
  console.log(report);
  console.log(`Đã lưu ${path}`);
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error('Không thể chạy báo cáo:', error instanceof Error ? error.name : 'UnknownError');
    process.exitCode = 1;
  });
}

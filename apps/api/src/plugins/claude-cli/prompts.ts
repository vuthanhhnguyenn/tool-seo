import type {
  ClaudeArticleBrief,
  ClaudeSkill,
  ClaudeSource,
} from '@seo/shared';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CatalogService } from '../../core/catalog/catalog.service';

const DIR = resolve(__dirname, '../../../prompts/claude-cli');
const load = (name: string) => readFileSync(resolve(DIR, `${name}.md`), 'utf8');
const NONE = '(không có)';

/** One pass, so text typed by the owner is never treated as a placeholder. */
const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] || NONE);

type Catalog = Pick<CatalogService, 'company' | 'products' | 'linkTargets'>;

/** Only names and descriptions: Claude reads the text of a skill when the work calls for it. */
export const systemPrompt = (skills: ClaudeSkill[]) =>
  fill(load('system').trim(), {
    skills: skills
      .filter((s) => s.enabled)
      .map((s) => `- ${s.name}: ${s.description}`)
      .join('\n'),
  });

export const analyzePrompt = (text: string) => fill(load('analyze'), { text });

export const analyzeRunPrompt = (
  type: ClaudeSource['type'],
  data: string,
  pages: string,
  text: string,
) => fill(load(`analyze-${type}`), { data, pages, text });

export const pageList = (catalog: Catalog, terms: string[]) =>
  catalog
    .linkTargets(terms)
    .slice(0, 20)
    .map((t) => `- ${t.title}: ${t.url}`)
    .join('\n');

/** The request for an article, with the same facts and catalog text kept for the rule check. */
export function writePrompt(
  brief: ClaudeArticleBrief,
  catalog: Catalog,
  research = '',
): { prompt: string; facts: string; catalogText: string } {
  const company = catalog.company();
  const targets = catalog.linkTargets([brief.keyword, ...brief.secondary]);
  const urls = new Set(
    targets.filter((t) => t.kind === 'product').map((t) => t.url),
  );
  const products = catalog
    .products()
    .filter((p) => urls.has(p.url))
    .slice(0, 6)
    .map((p) =>
      [
        `- ${p.name} (${p.url})`,
        p.price ? `  Giá trên website: ${p.price} đồng` : '',
        ...p.attributes.map((a) => `  ${a.name}: ${a.values.join(', ')}`),
        `  ${(p.shortDescription || p.description).slice(0, 600)}`,
      ]
        .filter((line) => line.trim())
        .join('\n'),
    )
    .join('\n');
  const facts = [
    `Thương hiệu: ${company.brand}`,
    company.contact && `Liên hệ: ${company.contact}`,
    company.deliveryAreas.length &&
      `Khu vực giao hàng: ${company.deliveryAreas.join(', ')}`,
    brief.facts,
  ]
    .filter(Boolean)
    .join('\n');
  const prompt = fill(load('write'), {
    keyword: brief.keyword,
    secondary: brief.secondary.join(', '),
    pageType:
      brief.pageType === 'blog' ? 'bài blog tìm hiểu' : 'trang sản phẩm',
    words: String(brief.words),
    notes: brief.notes,
    facts,
    products,
    research,
    pages: targets
      .slice(0, 20)
      .map((t) => `- ${t.title}: ${t.url}`)
      .join('\n'),
  });
  return { prompt, facts, catalogText: products };
}

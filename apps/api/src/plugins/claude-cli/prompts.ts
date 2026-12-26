import {
  EXTERNAL_LINKS,
  SKILL_FILE,
  type ClaudeArticleBrief,
  type ClaudeSkill,
  type ClaudeSource,
  type FindingDto,
  type Intent,
  type WritingStyle,
} from '@seo/shared';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type {
  CatalogService,
  CatalogSummary,
} from '../../core/catalog/catalog.service';
import type { Env } from '../../core/config/env';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import type { Topic } from '../../core/writer/writer-knowledge';

const DIR = resolve(__dirname, '../../../prompts/claude-cli');
const load = (name: string) => readFileSync(resolve(DIR, `${name}.md`), 'utf8');
/** The Writer describes each tone in one file; Claude follows the same text. */
const TONES = resolve(__dirname, '../../../../writer/prompts/tones.md');
const NONE = '(không có)';
const WRITING_SKILL = 'hupuna-article-writing';
const GUIDE_CHARS = 40_000;
const INTENTS: Record<Intent, string> = {
  informational: 'tìm hiểu',
  commercial: 'so sánh, tham khảo trước khi mua',
  transactional: 'mua hàng',
  navigational: 'tìm đúng một trang',
};

/** One pass, so text typed by the owner is never treated as a placeholder. */
const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] || NONE);

type Catalog = Pick<CatalogService, 'company' | 'products' | 'linkTargets'>;

/** Every page of the tool and how the parts fit together, so Claude hands out links that open. */
const projectMap = (
  env: Pick<Env, 'WEB_URL' | 'SITE_URL'>,
  { posts, pages, products }: CatalogSummary,
) =>
  fill(load('project').trim(), {
    web: env.WEB_URL,
    site: env.SITE_URL,
    counts: `${posts} bài viết, ${pages} trang, ${products} sản phẩm`,
  });

/** Only names and descriptions: Claude reads the text of a skill when the work calls for it. */
export const systemPrompt = (
  skills: ClaudeSkill[],
  env: Pick<Env, 'WEB_URL' | 'SITE_URL'>,
  summary: CatalogSummary,
) =>
  fill(load('system').trim(), {
    project: projectMap(env, summary),
    skills: skills
      .filter((s) => s.enabled)
      .map((s) => `- ${s.name}: ${s.description}`)
      .join('\n'),
  });

export const imagesNote = (count: number) =>
  `\n\nNgười dùng gửi kèm ${count} ảnh ở đầu tin nhắn này. Đọc kỹ từng ảnh và dùng những gì thấy được cho việc trên. Chỗ nào mờ hoặc không đọc được thì nói rõ, đừng đoán.`;

export const analyzePrompt = (text: string) => fill(load('analyze'), { text });

export const analyzeRunPrompt = (
  type: ClaudeSource['type'],
  data: string,
  pages: string,
  text: string,
  product = '',
) => fill(load(`analyze-${type}`), { data, pages, text, product });

export const pageList = (catalog: Catalog, terms: string[]) =>
  catalog
    .linkTargets(terms)
    .slice(0, 20)
    .map((t) => `- ${t.title}: ${t.url}`)
    .join('\n');

/** The writing skill as the owner last saved it, so what they change there shows in the next article. */
export const writingGuide = (skills: ClaudeSkill[]) =>
  (skills.find((s) => s.enabled && s.name === WRITING_SKILL)?.files ?? [])
    .filter((f) => !f.path.startsWith('evals/'))
    .map((f) =>
      f.path === SKILL_FILE
        ? f.content.replace(/^---[\s\S]*?\n---\s*/, '')
        : f.content,
    )
    .join('\n\n')
    .slice(0, GUIDE_CHARS);

/** The lists the rule check uses right now, with the changes made on the page "Quản lý Rule". */
function phrases(): string {
  const cfg = loadRuleConfig();
  const line = (label: string, ...lists: string[][]) =>
    `- ${label}: ${[...new Set(lists.flat())].join(', ')}`;
  return [
    line(
      'Câu sáo, câu thừa',
      cfg.banned,
      cfg.openingOnly,
      cfg.chatbot,
      cfg.structures,
      cfg.closingLines,
      cfg.selfReference,
    ),
    line('Từ nội bộ, kể chuyện nguồn', cfg.internalTerms, cfg.sourceTalk),
    line('Từ tuyệt đối', cfg.superlatives),
    line(
      'Viện dẫn mơ hồ, so sánh',
      cfg.vagueAuthority,
      cfg.competitorComparisons,
    ),
    line(
      'Heading giật tít, heading rỗng',
      cfg.baitHeadings,
      cfg.genericEndings,
    ),
    line('Tiếng Anh nên thay', cfg.englishWords),
    line(
      'Chỉ dùng khi có trong <thong_tin_hupuna>',
      cfg.commitments,
      cfg.safetyClaims,
      cfg.storyClaims,
    ),
    line('Tên không được nhắc', cfg.competitors),
  ].join('\n');
}

function toneText(style?: WritingStyle): string {
  const id = style?.tone ?? 'tu_van';
  const part = readFileSync(TONES, 'utf8')
    .split(/^## /m)
    .find((p) => p.startsWith(id));
  return [part?.slice(id.length).trim(), style?.toneNote]
    .filter(Boolean)
    .join(' Người dùng tả thêm: ');
}

const shapeText = (style?: WritingStyle) =>
  [
    style?.h2Count ? `đúng ${style.h2Count} mục H2` : 'số mục H2 tự quyết',
    style?.allowH3 === false ? 'không dùng H3' : 'được dùng H3',
    style?.addLinks === false && 'không chèn link nào',
  ]
    .filter(Boolean)
    .join(', ');

/** Only what Claude can fix by itself: missing facts and numbers to confirm wait for the owner. */
const FOR_OWNER = new Set(['WR-24', 'WR-62', 'WR-85', 'WR-92']);
export const fixable = (findings: FindingDto[]) =>
  findings.filter((f) => !FOR_OWNER.has(f.ruleId));

export const revisePrompt = (findings: FindingDto[], missing: string[] = []) =>
  fill(load('revise'), {
    findings: [
      ...missing.map((text) => `- Thiếu: ${text}`),
      ...findings.map((f) =>
        [
          `- ${f.level === 'W' ? 'Gợi ý' : 'Lỗi'}: ${f.message}`,
          f.quote && `"${f.quote}"`,
        ]
          .filter(Boolean)
          .join('. Chỗ này: '),
      ),
    ].join('\n'),
  });

export const factCheckPrompt = (numbers: string[]) =>
  fill(load('factcheck'), { numbers: numbers.join('; ') });

/** The request for an article, with the same facts and catalog text kept for the rule check. */
export function writePrompt(
  brief: ClaudeArticleBrief,
  catalog: Catalog,
  extra: {
    research?: string;
    knowledge?: string;
    guide?: string;
    topic?: Topic | null;
  } = {},
): { prompt: string; facts: string; catalogText: string } {
  const company = catalog.company();
  const targets = catalog.linkTargets([brief.keyword, ...brief.secondary]);
  const urls = new Set(
    targets.filter((t) => t.kind === 'product').map((t) => t.url),
  );
  // Products matching the keyword first, then the rest of the chosen group.
  const group = brief.groupId ? catalog.products(brief.groupId) : [];
  const matching = (group.length ? group : catalog.products()).filter((p) =>
    urls.has(p.url),
  );
  const named = extra.topic && new Set(extra.topic.productUrls);
  // A near namesake pulls the article towards another product, so only products the keyword names go in.
  const chosen = named
    ? catalog.products().filter((p) => named.has(p.url))
    : [...new Set([...matching, ...group])];
  const listed = chosen
    .slice(0, 6)
    .map((p) =>
      [
        `- ${p.name} (${p.url})`,
        p.price ? `  Giá trên website: ${p.price} đồng` : '',
        ...p.attributes.map((a) => `  ${a.name}: ${a.values.join(', ')}`),
        [p.shortDescription, p.description].join('\n').trim().slice(0, 3000),
      ]
        .filter((line) => line.trim())
        .join('\n'),
    )
    .join('\n');
  const products = extra.topic?.profile || listed;
  const facts = [
    `Thương hiệu: ${company.brand}`,
    company.contact && `Liên hệ: ${company.contact}`,
    company.deliveryAreas.length &&
      `Khu vực giao hàng: ${company.deliveryAreas.join(', ')}`,
    company.facts,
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
    intents: brief.intents.map((i) => INTENTS[i]).join('; '),
    shape: shapeText(brief.style),
    tone: toneText(brief.style),
    questions: brief.questions.map((q) => `- ${q}`).join('\n'),
    rewrite: brief.sourceUrl
      ? `Đây là bài viết lại từ ${brief.sourceUrl}. Đọc trang đó trước, giữ slug cũ và các ý còn đúng, sửa ý sai, bổ sung ý thiếu, không chép nguyên câu. Không đọc được trang thì viết mới theo từ khóa và vẫn giữ slug trong đường dẫn.`
      : ' ',
    guide: extra.guide ?? '',
    phrases: phrases(),
    knowledge: extra.knowledge ?? '',
    sense: extra.topic?.sense ?? '',
    confirmed: extra.topic?.confirmed ?? '',
    frame: extra.topic?.frame ?? '',
    sheet: extra.topic?.sheet ?? '',
    notes: brief.notes,
    facts,
    products,
    research: extra.research ?? '',
    external: EXTERNAL_LINKS.map((l) => `- ${l.title}: ${l.url}`).join('\n'),
    pages: targets
      .slice(0, 20)
      .map((t) => `- ${t.title}: ${t.url}`)
      .join('\n'),
  });
  // The rule check blocks a price that is not among the facts.
  const checked = [facts, extra.topic?.confirmed, extra.topic?.prices]
    .filter(Boolean)
    .join('\n');
  return { prompt, facts: checked, catalogText: products };
}

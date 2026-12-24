// Step 3: code removes competitor names, the AI judges the rest in batches.
import { Inject, Injectable } from '@nestjs/common';
import { DropReasonSchema } from '@seo/shared';
import { z } from 'zod';
import { CatalogService } from '../../core/catalog/catalog.service';
import { AiCallService } from '../../core/llm/ai-call.service';
import { LlmError } from '../../core/llm/llm.type';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runWithFixes } from '../../core/rules/engine/fix-loop';
import {
  type FilterInput,
  filterRules,
  type Verdict,
} from './rules/filter.rules';
import { type CatalogReaderPort, productFacts } from './collect.service';
import { INTENT_WORDS, onTopic } from './rules/expand.rules';
import { runScope } from './scope';
import { GroupService } from './group.service';
import { mapLimit } from '../../core/search/pool';
import { newProductFlag, normKey, spellingFix } from './keyword';
import {
  aiValue,
  type KeywordRow,
  ResearchRepo,
  type RunRow,
} from './research.repo';

const BATCH = 30;
const MAX_FACTS = 120;
// Findings of these rules mean the batch as a whole cannot be trusted.
const STRUCTURAL = ['FI-05', 'G-14'];
const answer = z.object({
  verdicts: z.array(
    z.object({
      id: z.number(),
      keep: z.boolean(),
      dropReason: DropReasonSchema.nullable(),
      groupId: z.number().nullable(),
      confidence: z.number(),
      relevance: z.number().int().min(1).max(5),
      /** Only when the AI cannot tell whether the word is about a product the company sells. */
      unsure: z.boolean().default(false),
      /** The right way to write a misspelt or unmarked keyword; empty when it is fine. */
      spelling: z.string().default(''),
      reason: z.string(),
    }),
  ),
});
const cfg = loadRuleConfig();
type Fix = { id: number; to: string };

type Product = ReturnType<CatalogReaderPort['products']>[number];

/** The product words of the seeds: buying words and accents left out. */
const seedWords = (seeds: string[]) =>
  new Set(
    seeds
      .flatMap((s) => normKey(s).split(' '))
      .filter((w) => w && !INTENT_WORDS.has(w)),
  );

const MAX_MATCHING = 25;
const NOT_JUDGED = 'AI chưa chấm được';

/** Names of the catalog products that hold every product word of a seed, each once. */
export function matchingProducts(
  products: Product[],
  seeds: string[],
): string[] {
  const names = products
    .filter((p) => onTopic(p.name, seeds.join(',')))
    .map((p) => p.name);
  return [...new Set(names)].slice(0, MAX_MATCHING);
}

/** Product facts with the products a seed names first, so the AI sees the right kind of goods. */
export function seedFacts(products: Product[], seeds: string[]): string[] {
  const wanted = seedWords(seeds);
  const named = (p: Product) =>
    normKey(p.name)
      .split(' ')
      .some((w) => wanted.has(w));
  return productFacts([
    ...products.filter(named),
    ...products.filter((p) => !named(p)),
  ]);
}

@Injectable()
export class FilterService {
  private readonly pending = new Map<number, Promise<void>>();
  /** What the provider said when it answered no batch call of a run. */
  private readonly refused = new Map<number, string>();
  constructor(
    private readonly repo: ResearchRepo,
    @Inject(CatalogService) private readonly catalog: CatalogReaderPort,
    @Inject(AiCallService) private readonly ai: AiCallService,
    private readonly grouper?: GroupService,
  ) {}

  async filterNew(runId: number): Promise<void> {
    const previous = this.pending.get(runId) ?? Promise.resolve();
    const current = previous.then(() => this.filterTodo(runId));
    this.pending.set(runId, current);
    try {
      await current;
    } finally {
      if (this.pending.get(runId) === current) this.pending.delete(runId);
    }
  }

  async filter(runId: number): Promise<void> {
    const run = await this.repo.run(runId);
    if (!run) throw new Error(`Không có lượt chạy ${runId}`);
    await this.repo.setStatus(runId, 'filtering');
    await this.pending.get(runId);
    await this.filterTodo(runId);
    await this.requireJudged(runId);
    await this.grouper?.group(runId);
    await this.repo.progress(runId, 100, 'Đã gom cụm');
    await this.repo.setStatus(runId, 'done');
    this.pending.delete(runId);
  }

  /** A run where the AI judged nothing must not end as done. */
  private async requireJudged(runId: number): Promise<void> {
    const why = this.refused.get(runId);
    this.refused.delete(runId);
    if (!why) return;
    const open = (await this.repo.keywords(runId)).filter(
      (k) => k.status.edited === null && k.dropReason !== 'ten_doi_thu',
    );
    if (open.length > 0 && open.every((k) => k.reason === NOT_JUDGED))
      throw new Error(`AI chưa lọc được từ nào. ${why}`);
  }

  private async filterTodo(runId: number): Promise<void> {
    const startedAt = Date.now();
    const run = await this.repo.run(runId);
    if (!run) throw new Error(`Không có lượt chạy ${runId}`);
    const { competitors } = this.catalog.company();
    const todo: KeywordRow[] = [];
    for (const k of await this.repo.keywords(runId)) {
      if (k.status.edited !== null || k.status.ai !== 'new') continue;
      const rival = competitors.find((c) =>
        ` ${normKey(k.text)} `.includes(` ${normKey(c)} `),
      );
      if (rival)
        await this.repo.updateKeyword(k.id, {
          status: aiValue('drop', `Chứa tên đối thủ "${rival}"`),
          dropReason: 'ten_doi_thu',
          reason: `Chứa tên đối thủ "${rival}"`,
          confidence: 1,
        });
      else todo.push(k);
    }

    const scope = runScope(this.catalog, run.groupId);
    const groups = scope.groups;
    const matching = matchingProducts(scope.products, run.seeds);
    const facts = seedFacts(scope.products, run.seeds)
      .slice(0, MAX_FACTS)
      .join('\n');

    // Alphabetical, so variants of one need land in the same batch.
    todo.sort((a, b) => normKey(a.text).localeCompare(normKey(b.text), 'vi'));
    const batches = Array.from(
      { length: Math.ceil(todo.length / BATCH) },
      (_, i) => todo.slice(i * BATCH, (i + 1) * BATCH),
    );
    let finished = 0;
    // Applied after every batch, so two of them cannot create the same word.
    const fixes: Fix[] = [];
    await this.repo.progress(runId, 45, `AI đang lọc ${todo.length} từ`);
    await mapLimit(batches, 4, async (batch) => {
      try {
        await this.judgeBatch(
          runId,
          run,
          batch,
          groups,
          facts,
          matching,
          fixes,
        );
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        // The provider refused or is down, unlike an answer that broke the rules.
        if (error instanceof LlmError && error.code !== 'SCHEMA')
          this.refused.set(runId, why);
        await this.hold(runId, batch, why);
      }
      finished++;
      await this.repo.progress(
        runId,
        45 + (25 * finished) / batches.length,
        `AI đang lọc, xong ${finished}/${batches.length} lô`,
      );
    });
    await this.applySpelling(runId, fixes);
    await this.repo.note(
      runId,
      `Thời gian: lọc ${Math.floor((Date.now() - startedAt) / 1000)} giây`,
    );
  }

  private async hold(
    runId: number,
    batch: KeywordRow[],
    why: string,
  ): Promise<void> {
    for (const k of batch)
      await this.repo.updateKeyword(k.id, {
        status: aiValue('review', NOT_JUDGED),
        reason: NOT_JUDGED,
      });
    await this.repo.note(runId, `${batch.length} từ cần xem tay: ${why}`);
  }

  private async judgeBatch(
    runId: number,
    run: RunRow,
    batch: KeywordRow[],
    groups: { id: number; name: string }[],
    facts: string,
    matching: string[],
    fixes: Fix[],
  ): Promise<void> {
    const base: FilterInput = {
      inputIds: batch.map((k) => k.id),
      verdicts: [],
      groupIds: groups.map((g) => g.id),
      newProduct: run.newProduct,
    };
    const ask = async (errors: string): Promise<FilterInput> => {
      const out = await this.ai.call({
        task: 'kw-filter',
        tier: 'cluster',
        promptFile: 'keyword-research/kw-filter.md',
        vars: {
          tu_khoa: batch.map((k) => `${k.id}: ${k.text}`).join('\n'),
          nhom: groups.map((g) => `${g.id}: ${g.name}`).join('\n'),
          san_pham: facts,
          san_pham_khop:
            matching.join('\n') || '(không có sản phẩm nào có tên khớp từ gốc)',
          san_pham_moi: newProductFlag(run.newProduct),
          loi: errors || '(không có)',
        },
        schema: answer,
        temperature: 0.2,
        maxOutputTokens: 6000,
      });
      return { ...base, verdicts: out.verdicts };
    };
    const { output, report } = await runWithFixes({
      input: await ask(''),
      rules: filterRules,
      judgeIds: [],
      cfg,
      textOf: () => '',
      judgeFn: () => Promise.resolve([]),
      fix: (_i, findings) =>
        ask(findings.map((f) => `id ${f.quote}: ${f.message}`).join('\n')),
    });
    const broken = report.findings.find((f) => STRUCTURAL.includes(f.ruleId));
    if (broken) {
      await this.hold(runId, batch, `${broken.ruleId}: ${broken.message}`);
      return;
    }
    const bad = new Set(report.findings.map((f) => Number(f.quote)));
    const byId = new Map<number, Verdict>(
      output.verdicts.map((v) => [v.id, v]),
    );
    for (const k of batch) {
      const v = byId.get(k.id);
      if (!v || bad.has(k.id)) {
        await this.hold(runId, [k], 'kết quả không đạt rule');
        continue;
      }
      const unsure = v.unsure;
      // A seed was typed by the user, so only the user may drop it.
      const droppedSeed = k.source === 'seed' && !v.keep;
      // Invented by the AI and typed by nobody: only the user may keep it.
      const unseen = k.source === 'ai' && k.seenIn.length === 0;
      const status =
        unsure || droppedSeed || unseen ? 'review' : v.keep ? 'keep' : 'drop';
      await this.repo.updateKeyword(k.id, {
        status: aiValue(status, v.reason),
        groupId: aiValue(v.groupId, v.reason),
        dropReason: v.dropReason,
        confidence: v.confidence,
        relevance: v.relevance,
        reason: v.reason,
        suggestion: v.keep ? 'keep' : 'drop',
      });
      const to = spellingFix(k.text, v.spelling ?? '');
      // The user typed the seed, so its spelling stays.
      if (
        to &&
        k.source !== 'seed' &&
        (v.keep || v.dropReason === 'sai_chinh_ta')
      )
        fixes.push({ id: k.id, to });
    }
  }

  /** A misspelt word gives way to the right one: dropped if that is listed, rewritten if not. */
  private async applySpelling(runId: number, fixes: Fix[]): Promise<void> {
    for (const { id, to } of fixes) {
      const all = await this.repo.keywords(runId);
      const k = all.find((x) => x.id === id);
      if (!k) continue;
      const twin = all.find(
        (x) => x.id !== id && normKey(x.text) === normKey(to),
      );
      if (twin) {
        const reason = `Sai chính tả, bản đúng: "${to}"`;
        await this.repo.updateKeyword(id, {
          status: aiValue('drop', reason),
          dropReason: 'sai_chinh_ta',
          suggestion: 'drop',
          reason,
        });
        if (twin.volume === null && k.volume !== null)
          await this.repo.updateKeyword(twin.id, { volume: k.volume });
        continue;
      }
      const reason = `Đã sửa chính tả từ "${k.text}". ${k.reason ?? ''}`.trim();
      // Dropped only for its spelling: the corrected word is wanted.
      const revived = k.dropReason === 'sai_chinh_ta';
      await this.repo.updateKeyword(id, {
        text: to,
        reason,
        ...(revived
          ? {
              status: aiValue('keep' as const, reason),
              dropReason: null,
              suggestion: 'keep' as const,
            }
          : {}),
      });
    }
  }
}

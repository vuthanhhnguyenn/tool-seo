// Step 2: seeds plus AI variants built only from catalog facts.
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CatalogService } from '../../core/catalog/catalog.service';
import { AiCallService } from '../../core/llm/ai-call.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runWithFixes } from '../../core/rules/engine/fix-loop';
import { runRules } from '../../core/rules/engine/runner';
import { type ExpandInput, expandRules } from './rules/expand.rules';
import { preflightRules } from './rules/preflight.rules';
import { dedupe, normKey } from './keyword';
import { ResearchRepo } from './research.repo';
import type { IdeasSource, VolumeStore } from '../../core/search/volume';

const PROMPTS = ['keyword-research/kw-expand.md'];
const NO_AREA = 'Chưa có. Vì vậy không sinh từ theo địa danh.';
const answer = z.object({
  variants: z.array(z.object({ text: z.string(), basedOn: z.string() })),
});
const cfg = loadRuleConfig();
/** Fewer searches than this a month are not worth a page. */
export const MIN_VOLUME = 10;
const MAX_IDEAS = 50;

export type CatalogReaderPort = Pick<
  CatalogService,
  'products' | 'groups' | 'company'
>;

/** Product names and attributes: the only facts variants may be built on. */
export function productFacts(
  products: ReturnType<CatalogReaderPort['products']>,
): string[] {
  const attributes = products.flatMap((p) =>
    p.attributes.map((a) => `${a.name}: ${a.values.join(', ')}`),
  );
  return [...new Set([...products.map((p) => p.name), ...attributes])];
}

@Injectable()
export class CollectService {
  constructor(
    private readonly repo: ResearchRepo,
    @Inject(CatalogService) private readonly catalog: CatalogReaderPort,
    @Inject(AiCallService) private readonly ai: AiCallService,
    private readonly ideaSource: IdeasSource | null = null,
    private readonly volumeStore: VolumeStore | null = null,
  ) {}

  /** Real searches from Google Ads; null when unavailable, so the AI guesses instead. */
  private async fromAds(
    runId: number,
    seeds: string[],
  ): Promise<Map<string, number | null> | null> {
    if (!this.ideaSource) return null;
    try {
      const { ideas, cost } = await this.ideaSource.ideas(seeds);
      const fetchedAt = new Date().toISOString();
      for (const i of ideas)
        this.volumeStore?.write(i.keyword.toLowerCase(), {
          volume: i.volume,
          fetchedAt,
        });
      const kept = ideas
        .filter((i) => (i.volume ?? 0) >= MIN_VOLUME)
        .slice(0, MAX_IDEAS);
      this.repo.note(
        runId,
        `Google Ads gợi ý ${ideas.length} từ, giữ ${kept.length} từ có từ ${MIN_VOLUME} lượt tìm/tháng (phí $${cost})`,
      );
      if (kept.length === 0) {
        this.repo.note(
          runId,
          'Google Ads không có từ nào đủ lượt tìm, dùng AI sinh từ. Hãy kiểm tra chính tả từ gốc.',
        );
        return null;
      }
      const all = new Map(ideas.map((i) => [normKey(i.keyword), i.volume]));
      return new Map([
        ...kept.map((i) => [i.keyword, i.volume] as const),
        ...seeds.map((s) => [s, all.get(normKey(s)) ?? null] as const),
      ]);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.repo.note(
        runId,
        `Không lấy được gợi ý Google Ads, dùng AI sinh từ: ${reason}`,
      );
      return null;
    }
  }

  async collect(runId: number): Promise<void> {
    const run = this.repo.run(runId);
    if (!run) throw new Error(`Không có lượt chạy ${runId}`);
    const products = this.catalog.products(run.groupId);
    const company = this.catalog.company();

    const pre = await runRules(
      preflightRules,
      { products, competitors: company.competitors, promptFiles: PROMPTS },
      cfg,
    );
    if (!pre.passed)
      throw new Error(
        pre.findings.map((f) => `${f.ruleId}: ${f.message}`).join('; '),
      );
    this.repo.note(
      runId,
      ...pre.findings.map((f) => `${f.ruleId}: ${f.message}`),
    );

    const found = run.seeds.map((text) => ({ text, source: 'seed' as const }));
    const ads = await this.fromAds(runId, run.seeds);
    if (ads) {
      const seedKeys = new Set(run.seeds.map(normKey));
      const have = new Set(
        this.repo.keywords(runId).map((k) => normKey(k.text)),
      );
      const items = dedupe([
        ...found,
        ...[...ads.keys()]
          .filter((text) => !seedKeys.has(normKey(text)))
          .map((text) => ({ text, source: 'ads' as const })),
      ]).filter((k) => !have.has(normKey(k.text)));
      this.repo.addKeywords(runId, items);
      const volumeOf = new Map([...ads].map(([t, v]) => [normKey(t), v]));
      for (const k of this.repo.keywords(runId)) {
        const volume = volumeOf.get(normKey(k.text));
        if (volume !== undefined && volume !== null)
          this.repo.updateKeyword(k.id, { volume });
      }
      this.repo.setStatus(runId, 'filtering');
      return;
    }
    const variants: { text: string; source: 'ai' }[] = [];
    for (const seed of run.seeds) {
      try {
        const base: ExpandInput = {
          seed,
          variants: [],
          productFacts: productFacts(products),
          deliveryAreas: company.deliveryAreas,
          competitors: company.competitors,
        };
        const ask = async (errors: string) => {
          const out = await this.ai.call({
            task: 'kw-expand',
            tier: 'write',
            promptFile: 'keyword-research/kw-expand.md',
            vars: {
              tu_goc: seed,
              san_pham: base.productFacts.join('\n'),
              khu_vuc: company.deliveryAreas.join(', ') || NO_AREA,
              loi: errors || '(không có)',
            },
            schema: answer,
            temperature: 0.7,
          });
          return {
            ...base,
            variants: out.variants.map((v) => ({
              ...v,
              source: 'ai' as const,
            })),
          };
        };
        const { output, report } = await runWithFixes({
          input: await ask(''),
          rules: expandRules,
          judgeIds: [],
          cfg,
          textOf: () => '',
          judgeFn: () => Promise.resolve([]),
          fix: (_i, findings) =>
            ask(findings.map((f) => `${f.quote}: ${f.message}`).join('\n')),
        });
        const bad = new Set(report.findings.map((f) => f.quote));
        variants.push(
          ...output.variants
            .filter((v) => !bad.has(v.text))
            .map((v) => ({ text: v.text.trim(), source: 'ai' as const })),
        );
        this.repo.note(
          runId,
          ...report.findings.map(
            (f) => `Bỏ biến thể "${f.quote}" (${f.ruleId}: ${f.message})`,
          ),
        );
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        this.repo.note(
          runId,
          `Không sinh được biến thể cho "${seed}": ${reason}`,
        );
      }
    }
    const have = new Set(this.repo.keywords(runId).map((k) => normKey(k.text)));
    this.repo.addKeywords(
      runId,
      dedupe([...found, ...variants]).filter((k) => !have.has(normKey(k.text))),
    );
    this.repo.setStatus(runId, 'filtering');
  }
}

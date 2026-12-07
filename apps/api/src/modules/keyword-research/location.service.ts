// Step: the AI gathers province-level locations from keywords in batches.
import { Inject, Injectable } from '@nestjs/common';
import { effective } from '@seo/shared';
import { z } from 'zod';
import { AiCallService } from '../../core/llm/ai-call.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runWithFixes } from '../../core/rules/engine/fix-loop';
import { mapLimit } from '../../core/search/pool';
import { normKey } from './keyword';
import { type LocationInput, locationRules } from './rules/location.rules';
import { aiValue, type KeywordRow, ResearchRepo } from './research.repo';

const BATCH = 30;
// Findings of these rules mean the batch as a whole cannot be trusted.
const STRUCTURAL = ['LO-02'];
const answer = z.object({
  places: z.array(
    z.object({
      id: z.number(),
      location: z.string().nullable(),
      matchedText: z.string().nullable(),
      reason: z.string(),
    }),
  ),
});
const cfg = loadRuleConfig();

@Injectable()
export class LocationService {
  constructor(
    private readonly repo: ResearchRepo,
    @Inject(AiCallService) private readonly ai: AiCallService,
  ) {}

  /** Canonical names already in the run (hand-edited ones too); a new label registers under its first spelling. */
  async gather(
    runId: number,
    progress?: (percent: number) => unknown,
  ): Promise<void> {
    const all = await this.repo.keywords(runId);
    const canonical = new Map<string, string>();
    for (const k of all) {
      const label = effective(k.location);
      if (label && label.trim() !== '' && !canonical.has(normKey(label)))
        canonical.set(normKey(label), label);
    }
    const todo = all.filter(
      (k) => effective(k.status) !== 'drop' && k.location.edited === null,
    );
    const batches = Array.from(
      { length: Math.ceil(todo.length / BATCH) },
      (_, i) => todo.slice(i * BATCH, (i + 1) * BATCH),
    );
    let finished = 0;
    await mapLimit(batches, 4, async (batch) => {
      try {
        await this.judgeBatch(runId, batch, canonical);
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        await this.hold(runId, batch, why);
      }
      finished++;
      progress?.(Math.round((100 * finished) / batches.length));
    });
    progress?.(100);
  }

  /** A whole batch that failed keeps its empty location; only a note says why. */
  private async hold(runId: number, batch: KeywordRow[], why: string) {
    await this.repo.note(
      runId,
      `${batch.length} từ chưa gom được địa điểm: ${why}`,
    );
  }

  private async judgeBatch(
    runId: number,
    batch: KeywordRow[],
    canonical: Map<string, string>,
  ): Promise<void> {
    const base: LocationInput = {
      inputIds: batch.map((k) => k.id),
      texts: Object.fromEntries(batch.map((k) => [k.id, k.text])),
      verdicts: [],
    };
    const ask = async (errors: string): Promise<LocationInput> => {
      const nhan_da_co =
        [...new Set(canonical.values())].join('\n') || '(chưa có)';
      const out = await this.ai.call({
        task: 'kw-location',
        tier: 'lite',
        promptFile: 'keyword-research/kw-location.md',
        vars: {
          tu_khoa: batch.map((k) => `${k.id}: ${k.text}`).join('\n'),
          nhan_da_co,
          loi: errors || '(không có)',
        },
        schema: answer,
        temperature: 0.2,
        maxOutputTokens: 4000,
      });
      return { ...base, verdicts: out.places };
    };
    const { output, report } = await runWithFixes({
      input: await ask(''),
      rules: locationRules,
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
    const byId = new Map(output.verdicts.map((v) => [v.id, v]));
    for (const k of batch) {
      const v = byId.get(k.id);
      // A word with its own finding keeps the location empty (LO-01, LO-03).
      if (!v || bad.has(k.id)) continue;
      const name = v.location?.trim() ?? '';
      let label = name;
      if (name) {
        const known = canonical.get(normKey(name));
        if (known) label = known;
        else canonical.set(normKey(name), name);
      }
      await this.repo.updateKeyword(k.id, {
        location: aiValue(label, v.reason),
      });
    }
  }
}

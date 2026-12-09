// Step 4: the AI groups kept keywords by meaning and names each group.
import { Inject, Injectable } from '@nestjs/common';
import { effective, IntentSchema, type Intent } from '@seo/shared';
import { z } from 'zod';
import { AiCallService } from '../../core/llm/ai-call.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runWithFixes } from '../../core/rules/engine/fix-loop';
import { aiValue, ResearchRepo } from './research.repo';
import {
  differentSpec,
  type GroupInput,
  groupRules,
} from './rules/group.rules';

export const MAX_GROUPED = 300;
const answer = z.object({
  groups: z.array(
    z.object({
      headId: z.number(),
      memberIds: z.array(z.number()),
      name: z.string(),
      intent: z.string(),
      reason: z.string(),
    }),
  ),
  unsure: z.array(z.number()),
});
const cfg = loadRuleConfig();

@Injectable()
export class GroupService {
  constructor(
    private readonly repo: ResearchRepo,
    @Inject(AiCallService) private readonly ai: AiCallService,
  ) {}

  /** Old clusters go only once the new grouping is valid; on failure they stay, with a note. */
  async group(runId: number): Promise<void> {
    const startedAt = Date.now();
    const all = await this.repo.keywords(runId);
    const clear = async () => {
      await this.repo.clearClusters(runId);
      for (const k of all)
        await this.repo.updateKeyword(k.id, {
          clusterId: aiValue<number | null>(null),
          doubtful: false,
        });
    };
    const wanted = all
      .filter((k) => effective(k.status) === 'keep')
      .sort(
        (a, b) =>
          Number(b.source === 'seed') - Number(a.source === 'seed') ||
          (b.volume ?? -1) - (a.volume ?? -1) ||
          a.id - b.id,
      );
    const kept = wanted.slice(0, MAX_GROUPED);
    if (wanted.length > kept.length)
      await this.repo.note(
        runId,
        `${wanted.length - kept.length} từ chưa được gom vì vượt ${MAX_GROUPED} từ, bạn tự xếp`,
      );
    if (kept.length === 0) {
      await clear();
      await this.repo.note(
        runId,
        `Thời gian: gom cụm ${Math.floor((Date.now() - startedAt) / 1000)} giây`,
      );
      return;
    }
    await this.repo.progress(runId, 70, `AI đang gộp nhóm ${kept.length} từ`);

    const ask = async (errors: string): Promise<GroupInput> => {
      const out = await this.ai.call({
        task: 'cl-group',
        tier: 'cluster',
        promptFile: 'keyword-research/cl-group.md',
        vars: {
          tu_khoa: kept
            .map(
              (k) =>
                `${k.id}: ${k.text}${k.volume === null ? '' : ` (${k.volume})`}`,
            )
            .join('\n'),
          loi: errors || '(không có)',
        },
        schema: answer,
        temperature: 0.2,
        maxOutputTokens: 20_000,
        timeoutMs: 180_000,
      });
      return { ...out, inputIds: kept.map((k) => k.id) };
    };
    try {
      const { output, report } = await runWithFixes({
        input: await ask(''),
        rules: groupRules,
        judgeIds: [],
        cfg,
        textOf: () => '',
        judgeFn: () => Promise.resolve([]),
        fix: (_i, f) => ask(f.map((x) => x.message).join('\n')),
      });
      if (!report.passed)
        throw new Error(report.findings.map((f) => f.message).join('; '));
      // Read every intent before clearing, so a bad answer loses nothing.
      const groups = output.groups.map((g) => ({
        ...g,
        intent: IntentSchema.parse(g.intent),
      }));
      await clear();
      const byId = new Map(kept.map((k) => [k.id, k]));
      const unsure = new Set(output.unsure);
      for (const g of groups) {
        const members = g.memberIds.map((id) => byId.get(id)!);
        // With volume the biggest keyword leads, whatever the AI picked.
        const head = members.some((m) => m.volume !== null)
          ? members.reduce((a, b) =>
              (b.volume ?? -1) > (a.volume ?? -1) ? b : a,
            )
          : byId.get(g.headId)!;
        const clusterId = await this.repo.addCluster(runId, {
          name: aiValue(g.name.trim()),
          headKeywordId: aiValue(head.id),
          intent: aiValue<Intent | null>(g.intent),
          reason: g.reason,
          evidence: [],
          ownPosition: null,
          flagged: false,
        });
        for (const m of members)
          await this.repo.updateKeyword(m.id, {
            clusterId: aiValue<number | null>(clusterId),
            doubtful:
              m.id !== head.id &&
              (unsure.has(m.id) || differentSpec(m.text, head.text)),
          });
      }
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      const old = (await this.repo.clusters(runId)).length
        ? ', giữ nguyên cụm cũ'
        : '';
      await this.repo.note(runId, `AI không gom cụm được${old}: ${why}`);
    }
    await this.repo.note(
      runId,
      `Thời gian: gom cụm ${Math.floor((Date.now() - startedAt) / 1000)} giây`,
    );
  }
}

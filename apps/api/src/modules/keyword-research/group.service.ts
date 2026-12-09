// Step 4: the AI groups the words not dropped, one cluster per article, then places the rest.
import { Inject, Injectable } from '@nestjs/common';
import { effective, IntentSchema, type Intent } from '@seo/shared';
import { z } from 'zod';
import { AiCallService } from '../../core/llm/ai-call.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runWithFixes } from '../../core/rules/engine/fix-loop';
import { aiValue, type KeywordRow, ResearchRepo } from './research.repo';
import {
  differentSpec,
  type GroupInput,
  groupRules,
} from './rules/group.rules';

/** Words grouped in one call; more get placed into those clusters afterwards. */
export const MAX_GROUPED = 150;
const PLACE_BATCH = 100;
/** PG-01 message for ids left out: those are placed later instead of failing the run. */
const MISSING = 'Thiếu id';
const groupShape = z.object({
  headId: z.number(),
  memberIds: z.array(z.number()),
  name: z.string(),
  intent: z.string(),
  reason: z.string(),
});
const answer = z.object({
  groups: z.array(groupShape),
  unsure: z.array(z.number()),
});
const placement = z.object({
  placed: z.array(z.object({ id: z.number(), clusterId: z.number() })),
  newGroups: z.array(groupShape),
});
const cfg = loadRuleConfig();

/** Words that belong in a cluster: everything the user or the AI did not drop. */
const wantsCluster = (k: KeywordRow) => effective(k.status) !== 'drop';
const line = (k: KeywordRow) =>
  `${k.id}: ${k.text}${k.volume === null ? '' : ` (${k.volume})`}`;
const seconds = (since: number) => Math.floor((Date.now() - since) / 1000);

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
      .filter(wantsCluster)
      .sort(
        (a, b) =>
          Number(b.source === 'seed') - Number(a.source === 'seed') ||
          (b.volume ?? -1) - (a.volume ?? -1) ||
          a.id - b.id,
      );
    const first = wanted.slice(0, MAX_GROUPED);
    if (first.length === 0) {
      await clear();
      return;
    }
    await this.repo.progress(runId, 70, `AI đang gom cụm ${first.length} từ`);

    const ask = async (errors: string): Promise<GroupInput> => {
      const out = await this.ai.call({
        task: 'cl-group',
        tier: 'cluster',
        promptFile: 'keyword-research/cl-group.md',
        vars: {
          tu_khoa: first.map(line).join('\n'),
          loi: errors || '(không có)',
        },
        schema: answer,
        temperature: 0.2,
        maxOutputTokens: 20_000,
        timeoutMs: 180_000,
      });
      return { ...out, inputIds: first.map((k) => k.id) };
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
        maxFixes: 1,
      });
      const broken = report.findings.filter(
        (f) => !f.message.startsWith(MISSING),
      );
      if (!report.passed && broken.length)
        throw new Error(broken.map((f) => f.message).join('; '));
      // Read every intent before clearing, so a bad answer loses nothing.
      const groups = output.groups.map((g) => ({
        ...g,
        intent: IntentSchema.parse(g.intent),
      }));
      await clear();
      const byId = new Map(first.map((k) => [k.id, k]));
      const unsure = new Set(output.unsure);
      const grouped = new Set<number>();
      for (const g of groups) {
        const members = g.memberIds
          .map((id) => byId.get(id))
          .filter((k): k is KeywordRow => k !== undefined);
        if (members.length === 0) continue;
        await this.addGroup(runId, g, members, unsure);
        for (const m of members) grouped.add(m.id);
      }
      await this.place(
        runId,
        wanted.filter((k) => !grouped.has(k.id)),
      );
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      const old = (await this.repo.clusters(runId)).length
        ? ', giữ nguyên cụm cũ'
        : '';
      await this.repo.note(runId, `AI không gom cụm được${old}: ${why}`);
    }
    await this.repo.note(
      runId,
      `Thời gian: gom cụm ${seconds(startedAt)} giây`,
    );
  }

  /** Puts words that have no cluster into one, without touching what exists. */
  async assign(runId: number): Promise<void> {
    const startedAt = Date.now();
    const loose = (await this.repo.keywords(runId)).filter(
      (k) =>
        wantsCluster(k) &&
        k.clusterId.edited === null &&
        k.clusterId.ai === null,
    );
    await this.place(runId, loose);
    await this.repo.note(runId, `Thời gian: xếp từ ${seconds(startedAt)} giây`);
  }

  private async addGroup(
    runId: number,
    g: { headId: number; name: string; intent: Intent; reason: string },
    members: KeywordRow[],
    unsure: Set<number>,
  ): Promise<void> {
    // With volume the biggest keyword leads, whatever the AI picked.
    const head = members.some((m) => m.volume !== null)
      ? members.reduce((a, b) => ((b.volume ?? -1) > (a.volume ?? -1) ? b : a))
      : (members.find((m) => m.id === g.headId) ?? members[0]);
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

  /** Asks the AI, a batch at a time, which cluster each word joins or what new one it needs. */
  private async place(runId: number, words: KeywordRow[]): Promise<void> {
    let left = 0;
    for (let at = 0; at < words.length; at += PLACE_BATCH) {
      const batch = words.slice(at, at + PLACE_BATCH);
      await this.repo.progress(
        runId,
        85,
        `AI đang xếp ${words.length} từ vào cụm`,
      );
      const open = new Map(batch.map((k) => [k.id, k]));
      try {
        const keywords = await this.repo.keywords(runId);
        const clusters = await this.repo.clusters(runId);
        const text = new Map(keywords.map((k) => [k.id, k.text]));
        const out = await this.ai.call({
          task: 'cl-assign',
          tier: 'cluster',
          promptFile: 'keyword-research/cl-assign.md',
          vars: {
            cum:
              clusters
                .map(
                  (c) =>
                    `${c.id}: ${effective(c.name)} | ${effective(c.intent) ?? ''} | ${text.get(effective(c.headKeywordId)) ?? ''}`,
                )
                .join('\n') || '(chưa có cụm nào)',
            tu_khoa: batch.map(line).join('\n'),
          },
          schema: placement,
          temperature: 0.2,
          maxOutputTokens: 10_000,
          timeoutMs: 120_000,
        });
        const known = new Set(clusters.map((c) => c.id));
        for (const p of out.placed) {
          if (!open.has(p.id) || !known.has(p.clusterId)) continue;
          await this.repo.updateKeyword(p.id, {
            clusterId: aiValue<number | null>(p.clusterId),
          });
          open.delete(p.id);
        }
        for (const g of out.newGroups) {
          const intent = IntentSchema.safeParse(g.intent);
          const members = g.memberIds
            .map((id) => open.get(id))
            .filter((k): k is KeywordRow => k !== undefined);
          if (!intent.success || !g.name.trim() || members.length === 0)
            continue;
          await this.addGroup(
            runId,
            { ...g, intent: intent.data },
            members,
            new Set(),
          );
          for (const m of members) open.delete(m.id);
        }
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        await this.repo.note(runId, `AI không xếp được một lô từ: ${why}`);
      }
      left += open.size;
    }
    if (left) await this.repo.note(runId, `${left} từ chưa xếp được vào cụm`);
  }
}

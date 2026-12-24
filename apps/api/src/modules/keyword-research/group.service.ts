// Step 4: the AI groups the words not dropped, one cluster per article, then places the rest.
import { Inject, Injectable } from '@nestjs/common';
import { effective, IntentSchema, type Intent } from '@seo/shared';
import { z } from 'zod';
import { AiCallService } from '../../core/llm/ai-call.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runWithFixes } from '../../core/rules/engine/fix-loop';
import { aiValue, type KeywordRow, ResearchRepo } from './research.repo';
import { normKey } from './keyword';
import {
  differentSpec,
  type GroupInput,
  groupRules,
} from './rules/group.rules';

/** Words grouped in one call; more get placed into those clusters afterwards. */
export const MAX_GROUPED = 150;
const PLACE_BATCH = 100;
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
const refined = z.object({
  analysis: z.string().default(''),
  groups: z.array(groupShape),
});
/** The editor's plan counts when it covers at least this share of the words. */
const MIN_COVERAGE = 0.8;
/** More clusters than this and the editor is asked once more for fewer. */
const MAX_CLUSTERS = 14;
const TARGET_CLUSTERS = 12;
/** A cluster bigger than this is probably two articles. */
const MAX_SIZE = 35;

/** What would send the plan back to the editor: too many clusters, blobs. */
const problems = (plan: { members: unknown[] }[]) =>
  Math.max(0, plan.length - MAX_CLUSTERS) +
  plan.filter((g) => g.members.length > MAX_SIZE).length;
const placement = z.object({
  placed: z.array(z.object({ id: z.number(), clusterId: z.number() })),
  newGroups: z.array(groupShape),
});
const cfg = loadRuleConfig();

/** Words that belong in a cluster: everything the user or the AI did not drop. */
const wantsCluster = (k: KeywordRow) => effective(k.status) !== 'drop';
const line = (k: KeywordRow) =>
  `${k.id}: ${k.text}${k.volume === null ? '' : ` (${k.volume})`}`;
const NL_ = String.fromCharCode(10);
const seconds = (since: number) => Math.floor((Date.now() - since) / 1000);

/** A cluster the AI proposed, with the words it holds. */
type Plan = {
  headId: number;
  name: string;
  intent: Intent | null;
  reason: string;
  members: KeywordRow[];
};

const layerCounts = (text: string) =>
  [...new Set([...normKey(text).matchAll(/\b(\d+)[\s-]*lop\b/g)].map((match) => Number(match[1])))];

const comparisonWords = /\b(?:so sanh|khac nhau|vs|voi|va|hay|nen chon|nen mua|tot hon)\b/;

/** Different layer counts need separate article topics unless one query compares them. */
function separateLayerSpecs(plan: Plan[]): Plan[] {
  return plan.flatMap((group) => {
    const memberLayers = group.members.map((member) => ({
      member,
      layers: layerCounts(member.text),
    }));
    const layers = [...new Set(memberLayers.flatMap((item) => item.layers))];
    if (layers.length < 2) return [group];

    const comparesAll = memberLayers.some(({ member, layers: mentioned }) => {
      const text = normKey(member.text);
      return (
        comparisonWords.test(text) &&
        layers.every((layer) => mentioned.includes(layer))
      );
    });
    if (comparesAll) return [group];
    if (memberLayers.some((item) => item.layers.length > 1)) return [group];

    const headLayer =
      memberLayers.find((item) => item.member.id === group.headId)?.layers[0] ??
      layers[0];
    const byLayer = new Map<number, KeywordRow[]>();
    for (const item of memberLayers) {
      const layer = item.layers[0] ?? headLayer;
      byLayer.set(layer, [...(byLayer.get(layer) ?? []), item.member]);
    }
    const baseName = group.name
      .normalize('NFC')
      .replace(/\d+\s*(?:lớp|lop)/giu, '')
      .replace(/\s+/g, ' ')
      .trim();
    return [...byLayer.entries()].map(([layer, members]) => ({
      ...group,
      headId: members.some((member) => member.id === group.headId)
        ? group.headId
        : members[0].id,
      name: `${baseName || group.name} ${layer} lớp`,
      reason: `${group.reason} Quy cách ${layer} lớp được giữ riêng.`,
      members,
    }));
  });
}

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
        tier: 'plan',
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
      // The rules only steer the one fix round: whatever is usable is kept.
      const { output } = await runWithFixes({
        input: await ask(''),
        rules: groupRules,
        judgeIds: [],
        cfg,
        textOf: () => '',
        judgeFn: () => Promise.resolve([]),
        fix: (_i, f) => ask(f.map((x) => x.message).join('\n')),
        maxFixes: 1,
      });
      const byId = new Map(first.map((k) => [k.id, k]));
      const grouped = new Set<number>();
      const groups = output.groups.flatMap((g) => {
        // A word stays in the first group that lists it.
        const members: KeywordRow[] = [];
        for (const id of g.memberIds) {
          const k = byId.get(id);
          if (k && !grouped.has(id)) {
            grouped.add(id);
            members.push(k);
          }
        }
        if (members.length === 0) return [];
        const intent = IntentSchema.safeParse(g.intent);
        return [{ ...g, intent: intent.success ? intent.data : null, members }];
      });
      if (groups.length === 0)
        throw new Error('AI không trả về cụm nào dùng được');
      await this.repo.progress(runId, 78, `AI đang biên tập ${groups.length} cụm`);
      const plan = (await this.edit(runId, groups, first)) ?? groups;
      grouped.clear();
      for (const g of plan) for (const m of g.members) grouped.add(m.id);
      await clear();
      const unsure = new Set(output.unsure);
      for (const g of separateLayerSpecs(plan))
        await this.addGroup(runId, g, g.members, unsure);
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

  /**
   * A second AI pass reads the whole draft as an SEO editor: merges clusters that one
   * article would cover, moves misplaced words, fixes intents. Null keeps the draft.
   */
  private async edit(
    runId: number,
    draft: Plan[],
    words: KeywordRow[],
  ): Promise<Plan[] | null> {
    const first = await this.editRound(runId, words, draft, '(không có)');
    if (!first || problems(first.plan) === 0) return first?.plan ?? null;
    // Too many clusters or a blob: one more round that asks for fewer and for splitting.
    const asks: string[] = [];
    if (first.plan.length > MAX_CLUSTERS)
      asks.push(
        `Bản bạn vừa đưa có ${first.plan.length} cụm, quá nhiều: gộp xuống tối đa ${TARGET_CLUSTERS} cụm.`,
      );
    for (const g of first.plan.filter((x) => x.members.length > MAX_SIZE))
      asks.push(
        `Cụm "${g.name}" có ${g.members.length} từ, trên ${MAX_SIZE} từ: tách theo mục đích (bán hàng với kiến thức, hai công dụng khác nhau).`,
      );
    asks.push(
      'Không giữ cụm gom từ rời không cùng chủ đề (thương hiệu, an toàn, khác): đưa từng từ về bài trả lời được nó.',
    );
    const again = await this.editRound(
      runId,
      words,
      first.plan,
      asks.join(' '),
    );
    const best =
      again && problems(again.plan) < problems(first.plan) ? again : first;
    if (problems(best.plan) > 0)
      await this.repo.note(
        runId,
        `Sau khi biên tập còn ${best.plan.length} cụm, lớn nhất ${Math.max(...best.plan.map((g) => g.members.length))} từ: nhiều hơn dự kiến`,
      );
    return best.plan;
  }

  /** One editor round over a plan; null when it fails or loses too many words. */
  private async editRound(
    runId: number,
    words: KeywordRow[],
    from: Plan[],
    hint: string,
  ): Promise<{ plan: Plan[] } | null> {
    const inPlan = new Set(from.flatMap((g) => g.members.map((m) => m.id)));
    const blocks = from.map(
      (g) =>
        `## ${g.name} (${g.intent ?? ''})` +
        NL_ +
        g.members.map(line).join(NL_),
    );
    const loose = words.filter((k) => !inPlan.has(k.id));
    if (loose.length)
      blocks.push('## Chưa xếp' + NL_ + loose.map(line).join(NL_));
    try {
      const out = await this.ai.call({
        task: 'cl-refine',
        tier: 'plan',
        promptFile: 'keyword-research/cl-refine.md',
        vars: { cum_nhap: blocks.join(NL_ + NL_), luu_y: hint },
        schema: refined,
        temperature: 0.2,
        maxOutputTokens: 12_000,
        timeoutMs: 180_000,
      });
      const byId = new Map(words.map((k) => [k.id, k]));
      const taken = new Set<number>();
      const plan = out.groups.flatMap((g): Plan[] => {
        // A word stays in the first cluster that lists it; unknown ids are ignored.
        const members: KeywordRow[] = [];
        for (const id of g.memberIds) {
          const k = byId.get(id);
          if (k && !taken.has(id)) {
            taken.add(id);
            members.push(k);
          }
        }
        if (members.length === 0) return [];
        const intent = IntentSchema.safeParse(g.intent);
        return [{ ...g, intent: intent.success ? intent.data : null, members }];
      });
      if (taken.size < words.length * MIN_COVERAGE) {
        await this.repo.note(
          runId,
          'AI biên tập cụm làm mất nhiều từ, dùng bản trước đó',
        );
        return null;
      }
      if (out.analysis.trim())
        await this.repo.note(
          runId,
          `Phân tích gom cụm: ${out.analysis.trim().slice(0, 1500)}`,
        );
      return { plan };
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      await this.repo.note(
        runId,
        `AI biên tập cụm lỗi, dùng bản trước đó: ${why}`,
      );
      return null;
    }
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
    g: { headId: number; name: string; intent: Intent | null; reason: string },
    members: KeywordRow[],
    unsure: Set<number>,
  ): Promise<void> {
    // With volume the biggest keyword leads, whatever the AI picked.
    const head = members.some((m) => m.volume !== null)
      ? members.reduce((a, b) => ((b.volume ?? -1) > (a.volume ?? -1) ? b : a))
      : (members.find((m) => m.id === g.headId) ?? members[0]);
    const clusterId = await this.repo.addCluster(runId, {
      name: aiValue(g.name.trim() || head.text),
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
          tier: 'plan',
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

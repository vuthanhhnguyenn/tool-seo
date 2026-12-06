// Step 4: group by shared Google results, then let the AI name each group.
import { Inject, Injectable } from '@nestjs/common';
import { effective, IntentSchema, type Intent } from '@seo/shared';
import { z } from 'zod';
import { CatalogService } from '../../core/catalog/catalog.service';
import { AiCallService } from '../../core/llm/ai-call.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runWithFixes } from '../../core/rules/engine/fix-loop';
import type { Rule } from '../../core/rules/engine/types';
import { mapLimit } from '../../core/search/pool';
import { type Batch, batchRules } from './rules/batch.rules';
import { nameRules, type PairInput, pairRules } from './rules/cluster.rules';
import type { SerpResult } from '../../core/search/geekflare.client';
import { SerpService } from '../../core/search/serp.service';
import { isMarketplaceOrSocial, normalizeUrl } from '../../core/search/url';
import {
  candidatePairs,
  clusterKeywords,
  type Item,
  ownPosition,
} from './cluster';
import { overlap } from '../../core/search/url';
import type { CatalogReaderPort } from './collect.service';
import { aiValue, type KeywordRow, ResearchRepo } from './research.repo';

const OWN_DOMAIN = 'hupuna.com';
const PARALLEL = 4;
/** Above this many uncertain pairs, asking them all up front costs more than it saves. */
const MAX_PREFETCH = 80;
/** Pairs or clusters sent to the AI in one call. */
const BATCH = 8;
const pairAnswer = z.object({
  answers: z.array(
    z.object({ pair: z.number(), merge: z.boolean(), reason: z.string() }),
  ),
});
const nameAnswer = z.object({
  clusters: z.array(
    z.object({
      cluster: z.number(),
      name: z.string(),
      intent: z.string(),
      reason: z.string(),
      evidence: z.array(z.string()),
    }),
  ),
});
type Side = { text: string; results: SerpResult[] };
type Pair = { head: Side; other: Side; shared: number };
type Decision = { merge: boolean; reason: string };
type Named = {
  name: string;
  intent: Intent;
  reason: string;
  evidence: string[];
};
type ToName = { headId: number; members: KeywordRow[]; head: SerpResult[] };

const chunks = <T>(items: T[]) =>
  Array.from({ length: Math.ceil(items.length / BATCH) }, (_, i) =>
    items.slice(i * BATCH, (i + 1) * BATCH),
  );
const cfg = loadRuleConfig();

const listing = (results: SerpResult[]) =>
  results
    .slice(0, 10)
    // Tracking queries make URLs very long and cut the answer off.
    .map((r) => `${r.position}. ${r.title} | ${normalizeUrl(r.url)}`)
    .join('\n');

@Injectable()
export class ClusterService {
  constructor(
    private readonly repo: ResearchRepo,
    private readonly serp: SerpService,
    @Inject(CatalogService) private readonly catalog: CatalogReaderPort,
    @Inject(AiCallService) private readonly ai: AiCallService,
  ) {}

  async cluster(runId: number): Promise<void> {
    const startedAt = Date.now();
    await this.repo.setStatus(runId, 'clustering');
    await this.repo.progress(runId, 70, 'Đang so kết quả Google');
    const rows = new Map<number, KeywordRow>();
    const results = new Map<number, SerpResult[]>();
    // Full lists, kept for the real position of the company site.
    const raw = new Map<number, SerpResult[]>();
    const items: Item[] = [];
    const kept = (await this.repo.keywords(runId)).filter(
      (k) => effective(k.status) === 'keep',
    );
    for (const k of kept) {
      rows.set(k.id, k);
      if (k.serpState !== 'done') continue;
      const found = await this.serp.peek(k.text);
      if (!found) continue;
      raw.set(k.id, found);
      const pages = found.filter((r) => !isMarketplaceOrSocial(r.url));
      results.set(k.id, pages);
      items.push({
        id: k.id,
        urls: pages.map((r) => r.url),
        volume: k.volume,
        rank: (k.source === 'seed' ? 0 : 1_000_000) + k.id,
      });
    }
    const side = (id: number): Side => ({
      text: rows.get(id)?.text ?? '',
      results: results.get(id) ?? [],
    });
    const toPair = (item: Item, head: Item): Pair => ({
      head: side(head.id),
      other: side(item.id),
      shared: overlap(item.urls, head.urls),
    });
    const key = (a: Item, b: Item) =>
      [a.id, b.id].sort((x, y) => x - y).join('-');

    // Each answer is asked once; the order of the pair does not change it.
    const answers = new Map<string, Decision>();
    const pairs = candidatePairs(items);
    if (pairs.length <= MAX_PREFETCH)
      await mapLimit(chunks(pairs), PARALLEL, async (batch) => {
        const decided = await this.decide(
          runId,
          batch.map(([a, b]) => toPair(b, a)),
        );
        batch.forEach(([a, b], i) => answers.set(key(a, b), decided[i]));
      });
    const clusters = await clusterKeywords(items, async (item, head) => {
      let answer = answers.get(key(item, head));
      if (!answer) {
        [answer] = await this.decide(runId, [toPair(item, head)]);
        answers.set(key(item, head), answer);
      }
      return answer;
    });

    // Words that were not looked up stay with their first group ("AI đoán").
    const before = await this.repo.clusters(runId);
    const final = clusters.map((c) => ({
      headId: c.headId,
      reasons: c.reasons,
      memberIds: [...c.memberIds],
      looked: c.memberIds,
      from: undefined as (typeof before)[number] | undefined,
    }));
    for (const old of before) {
      const members = kept.filter((k) => effective(k.clusterId) === old.id);
      const guesses = members.filter((k) => !results.has(k.id));
      if (guesses.length === 0) continue;
      const headId = effective(old.headKeywordId);
      const anchor =
        members.find((m) => m.id === headId && results.has(m.id)) ??
        members.find((m) => results.has(m.id) && !m.doubtful);
      const home = anchor && final.find((c) => c.looked.includes(anchor.id));
      if (home) home.memberIds.push(...guesses.map((g) => g.id));
      else
        final.push({
          headId: guesses.find((g) => g.id === headId)?.id ?? guesses[0].id,
          memberIds: guesses.map((g) => g.id),
          looked: [],
          reasons: [],
          from: old,
        });
    }

    await this.repo.progress(runId, 85, `Đang đặt tên ${clusters.length} cụm`);
    const toName: ToName[] = final
      .filter((c) => c.looked.length > 0)
      .map((c) => ({
        headId: c.headId,
        members: c.looked.map((id) => rows.get(id) as KeywordRow),
        head: results.get(c.headId) ?? [],
      }));
    const named = new Map<number, Named>();
    await mapLimit(chunks(toName), PARALLEL, async (batch) => {
      const out = await this.name(batch);
      batch.forEach((c, i) => {
        const n = out[i];
        if (n) named.set(c.headId, n);
      });
    });

    await this.repo.clearClusters(runId);
    for (const k of await this.repo.keywords(runId))
      await this.repo.updateKeyword(k.id, {
        clusterId: aiValue<number | null>(null),
      });
    for (const c of final) {
      const text = rows.get(c.headId)?.text ?? '';
      const got = named.get(c.headId);
      const failed = c.looked.length > 0 && !got;
      if (failed) await this.repo.note(runId, `Cụm "${text}" cần đặt tên tay`);
      const id = await this.repo.addCluster(runId, {
        name: aiValue(got?.name ?? (c.from ? effective(c.from.name) : text)),
        headKeywordId: aiValue(c.headId),
        intent: aiValue<Intent | null>(
          got?.intent ?? (c.from ? effective(c.from.intent) : null),
        ),
        reason: [got?.reason ?? c.from?.reason, ...new Set(c.reasons)]
          .filter(Boolean)
          .join(' · '),
        evidence: got?.evidence ?? [],
        ownPosition: ownPosition(raw.get(c.headId) ?? [], OWN_DOMAIN),
        flagged: failed,
      });
      for (const member of c.memberIds)
        await this.repo.updateKeyword(member, {
          clusterId: aiValue<number | null>(id),
        });
    }
    await this.repo.progress(runId, 100, 'Xong');
    await this.repo.note(
      runId,
      `Thời gian: phân cụm ${Math.floor((Date.now() - startedAt) / 1000)} giây`,
    );
    await this.repo.setStatus(runId, 'done');
  }

  /** One batch call under the rules: only the items that fail are asked again. */
  private async batched<T, I>(
    inputs: T[],
    rules: Rule<Batch<I>>[],
    ask: (open: number[], errors: string) => Promise<Map<number, I>>,
  ): Promise<{ items: (I | null)[]; failed: Set<number> }> {
    const merge = (items: (I | null)[], got: Map<number, I>) => ({
      items: items.map((item, i) => got.get(i) ?? item),
    });
    const all = inputs.map((_, i) => i);
    const empty: (I | null)[] = inputs.map(() => null);
    const { output, report } = await runWithFixes({
      input: merge(empty, await ask(all, '')),
      rules,
      judgeIds: [],
      cfg,
      textOf: () => '',
      judgeFn: () => Promise.resolve([]),
      fix: async (batch, findings) => {
        const open = [...new Set(findings.map((f) => Number(f.quote)))];
        const errors = findings
          .map((f) => `Mục ${Number(f.quote) + 1}: ${f.message}`)
          .join('\n');
        return merge(batch.items, await ask(open, errors));
      },
    });
    return {
      items: output.items,
      failed: new Set(report.findings.map((f) => Number(f.quote))),
    };
  }

  /** Asks about several pairs at once. */
  private async decide(runId: number, pairs: Pair[]): Promise<Decision[]> {
    let why = 'AI trả lời không đạt rule';
    let result: { items: (PairInput | null)[]; failed: Set<number> } | null =
      null;
    try {
      result = await this.batched(
        pairs,
        batchRules('CL-07', pairRules),
        async (open, errors) => {
          const answer = await this.ai.call({
            task: 'cl-pair',
            tier: 'cluster',
            promptFile: 'keyword-research/cl-pair.md',
            vars: {
              cac_cap: open
                .map((i) => {
                  const p = pairs[i];
                  return `Cặp ${i + 1} (trùng ${p.shared} trang)\nTừ A: ${p.head.text}\n${listing(p.head.results)}\nTừ B: ${p.other.text}\n${listing(p.other.results)}`;
                })
                .join('\n\n'),
              loi: errors || '(không có)',
            },
            schema: pairAnswer,
            temperature: 0.2,
            maxOutputTokens: 3000,
            timeoutMs: 60_000,
          });
          return new Map(
            answer.answers
              .filter((a) => open.includes(a.pair - 1))
              .map((a) => [
                a.pair - 1,
                {
                  merge: a.merge,
                  reason: a.reason,
                  shared: pairs[a.pair - 1].shared,
                  headUrlCount: pairs[a.pair - 1].head.results.length,
                  otherUrlCount: pairs[a.pair - 1].other.results.length,
                },
              ]),
          );
        },
      );
    } catch (error) {
      why = error instanceof Error ? error.message : String(error);
    }
    const decisions: Decision[] = [];
    for (const [i, p] of pairs.entries()) {
      const d = result?.items[i];
      if (d && !result?.failed.has(i)) {
        decisions.push({ merge: d.merge, reason: d.reason });
        continue;
      }
      await this.repo.note(
        runId,
        `Chưa quyết được "${p.other.text}" với "${p.head.text}" (${why})`,
      );
      decisions.push({ merge: false, reason: why });
    }
    return decisions;
  }

  /** Names several clusters in one call; one that keeps breaking a rule is left to the user. */
  private async name(batch: ToName[]): Promise<(Named | null)[]> {
    try {
      const { items, failed } = await this.batched(
        batch,
        batchRules('CL-08', nameRules),
        async (open, errors) => {
          const answer = await this.ai.call({
            task: 'cl-name',
            tier: 'cluster',
            promptFile: 'keyword-research/cl-name.md',
            vars: {
              cac_cum: open
                .map((i) => {
                  const c = batch[i];
                  return `Cụm ${i + 1}\nTừ đại diện: ${c.members.find((m) => m.id === c.headId)?.text ?? ''}\nCác từ: ${c.members.map((m) => m.text).join(', ')}\nKết quả Google của từ đại diện:\n${listing(c.head)}`;
                })
                .join('\n\n'),
              loi: errors || '(không có)',
            },
            schema: nameAnswer,
            temperature: 0.2,
            maxOutputTokens: 6000,
            timeoutMs: 90_000,
          });
          return new Map(
            answer.clusters
              .filter((a) => open.includes(a.cluster - 1))
              .map((a) => {
                const c = batch[a.cluster - 1];
                return [
                  a.cluster - 1,
                  {
                    name: a.name,
                    intent: a.intent,
                    reason: a.reason,
                    evidence: a.evidence,
                    headTop: c.head.map((r) => r.url),
                    headId: c.headId,
                    members: c.members.map((m) => ({
                      id: m.id,
                      volume: m.volume,
                    })),
                  },
                ];
              }),
          );
        },
      );
      return items.map((n, i) =>
        n && !failed.has(i)
          ? {
              name: n.name.trim(),
              intent: IntentSchema.parse(n.intent),
              reason: n.reason,
              evidence: n.evidence,
            }
          : null,
      );
    } catch {
      return batch.map(() => null);
    }
  }
}

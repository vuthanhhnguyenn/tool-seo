// Step 4: group by shared Google results, then let the AI name each group.
import { Inject, Injectable } from '@nestjs/common';
import { effective, IntentSchema, type Intent } from '@seo/shared';
import { z } from 'zod';
import { CatalogService } from '../../core/catalog/catalog.service';
import { AiCallService } from '../../core/llm/ai-call.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runWithFixes } from '../../core/rules/engine/fix-loop';
import {
  type NameInput,
  nameRules,
  type PairInput,
  pairRules,
} from './rules/cluster.rules';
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
const MAX_PREFETCH = 40;
const pairAnswer = z.object({ merge: z.boolean(), reason: z.string() });
const nameAnswer = z.object({
  name: z.string(),
  intent: z.string(),
  reason: z.string(),
  evidence: z.array(z.string()),
});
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
    this.repo.setStatus(runId, 'clustering');
    const rows = new Map<number, KeywordRow>();
    const results = new Map<number, SerpResult[]>();
    // Full lists, kept for the real position of the company site.
    const raw = new Map<number, SerpResult[]>();
    const items: Item[] = [];
    for (const k of this.repo.keywords(runId)) {
      if (effective(k.status) !== 'keep' || k.serpState !== 'done') continue;
      const found = this.serp.peek(k.text);
      if (!found) continue;
      rows.set(k.id, k);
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
    const text = (id: number) => rows.get(id)?.text ?? '';

    // Each answer is asked once; the order of the pair does not change it.
    const answers = new Map<
      string,
      Promise<{ merge: boolean; reason: string }>
    >();
    const ask = (a: Item, b: Item) => {
      const key = [a.id, b.id].sort((x, y) => x - y).join('-');
      let answer = answers.get(key);
      if (!answer) {
        answer = this.decide(
          runId,
          { text: text(a.id), results: results.get(a.id) ?? [] },
          { text: text(b.id), results: results.get(b.id) ?? [] },
          overlap(a.urls, b.urls),
        );
        answers.set(key, answer);
      }
      return answer;
    };
    const pairs = candidatePairs(items);
    if (pairs.length <= MAX_PREFETCH)
      for (let i = 0; i < pairs.length; i += PARALLEL)
        await Promise.all(
          pairs.slice(i, i + PARALLEL).map(([a, b]) => ask(a, b)),
        );
    const clusters = await clusterKeywords(items, (item, head) =>
      ask(item, head),
    );

    const names: Awaited<ReturnType<ClusterService['name']>>[] = [];
    for (let i = 0; i < clusters.length; i += PARALLEL)
      names.push(
        ...(await Promise.all(
          clusters.slice(i, i + PARALLEL).map((c) =>
            this.name(
              c.headId,
              c.memberIds.map((id) => rows.get(id) as KeywordRow),
              results.get(c.headId) ?? [],
            ),
          ),
        )),
      );

    this.repo.clearClusters(runId);
    for (const [i, c] of clusters.entries()) {
      const head = raw.get(c.headId) ?? [];
      const named = names[i];
      if (!named)
        this.repo.note(runId, `Cụm "${text(c.headId)}" cần đặt tên tay`);
      const id = this.repo.addCluster(runId, {
        name: aiValue(named?.name ?? text(c.headId)),
        headKeywordId: aiValue(c.headId),
        intent: aiValue<Intent | null>(named?.intent ?? null),
        reason: [named?.reason, ...new Set(c.reasons)]
          .filter(Boolean)
          .join(' · '),
        evidence: named?.evidence ?? [],
        ownPosition: ownPosition(head, OWN_DOMAIN),
        flagged: !named,
      });
      for (const member of c.memberIds)
        this.repo.updateKeyword(member, { clusterId: aiValue(id) });
    }
    this.repo.setStatus(runId, 'done');
  }

  private async decide(
    runId: number,
    other: { text: string; results: SerpResult[] },
    head: { text: string; results: SerpResult[] },
    shared: number,
  ): Promise<{ merge: boolean; reason: string }> {
    const no = (why: string) => {
      this.repo.note(
        runId,
        `Chưa quyết được "${other.text}" với "${head.text}" (${why})`,
      );
      return { merge: false, reason: why };
    };
    const ask = async (errors: string): Promise<PairInput> => {
      const out = await this.ai.call({
        task: 'cl-pair',
        tier: 'cluster',
        promptFile: 'keyword-research/cl-pair.md',
        vars: {
          tu_a: head.text,
          ket_qua_a: listing(head.results),
          tu_b: other.text,
          ket_qua_b: listing(other.results),
          so_trung: String(shared),
          loi: errors || '(không có)',
        },
        schema: pairAnswer,
        temperature: 0.2,
        maxOutputTokens: 500,
      });
      return {
        ...out,
        shared,
        headUrlCount: head.results.length,
        otherUrlCount: other.results.length,
      };
    };
    try {
      const { output, report } = await runWithFixes({
        input: await ask(''),
        rules: pairRules,
        judgeIds: [],
        cfg,
        textOf: () => '',
        judgeFn: () => Promise.resolve([]),
        fix: (_i, f) => ask(f.map((x) => x.message).join('\n')),
      });
      return report.passed
        ? { merge: output.merge, reason: output.reason }
        : no('AI trả lời không đạt rule');
    } catch (error) {
      return no(error instanceof Error ? error.message : String(error));
    }
  }

  private async name(
    headId: number,
    members: KeywordRow[],
    head: SerpResult[],
  ): Promise<{
    name: string;
    intent: Intent;
    reason: string;
    evidence: string[];
  } | null> {
    const ask = async (errors: string): Promise<NameInput> => {
      const out = await this.ai.call({
        task: 'cl-name',
        tier: 'cluster',
        promptFile: 'keyword-research/cl-name.md',
        vars: {
          tu_dai_dien: members.find((m) => m.id === headId)?.text ?? '',
          cac_tu: members.map((m) => m.text).join('\n'),
          ket_qua: listing(head),
          loi: errors || '(không có)',
        },
        schema: nameAnswer,
        temperature: 0.2,
        maxOutputTokens: 2500,
      });
      return {
        ...out,
        headTop: head.map((r) => r.url),
        headId,
        members: members.map((m) => ({ id: m.id, volume: m.volume })),
      };
    };
    try {
      const { output, report } = await runWithFixes({
        input: await ask(''),
        rules: nameRules,
        judgeIds: [],
        cfg,
        textOf: () => '',
        judgeFn: () => Promise.resolve([]),
        fix: (_i, f) => ask(f.map((x) => x.message).join('\n')),
      });
      if (!report.passed) return null;
      return {
        name: output.name.trim(),
        intent: IntentSchema.parse(output.intent),
        reason: output.reason,
        evidence: output.evidence,
      };
    } catch {
      return null;
    }
  }
}

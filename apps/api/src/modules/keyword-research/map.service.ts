// Step 5: every cluster gets one target page. Code picks the candidates, the AI only chooses among them.
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  type ClusterTarget,
  effective,
  type MapResult,
} from '@seo/shared';
import { z } from 'zod';
import { CatalogService } from '../../core/catalog/catalog.service';
import type { LinkTarget } from '../../core/catalog/match-link-targets';
import { AiCallService } from '../../core/llm/ai-call.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runWithFixes } from '../../core/rules/engine/fix-loop';
import type { Finding, Rule } from '../../core/rules/engine/types';
import { aiValue, type ClusterRow, ResearchRepo } from './research.repo';

/** Clusters per AI call. */
export const MAP_BATCH = 20;
const MAX_CANDIDATES = 5;
const cfg = loadRuleConfig();

const decision = z.object({
  clusterId: z.number(),
  kind: z.enum(['existing', 'new', 'later']),
  url: z.string().optional(),
  title: z.string().optional(),
  reason: z.string().default(''),
});
const answer = z.object({ decisions: z.array(decision) });
type Decision = z.infer<typeof decision>;

export type MapInput = {
  decisions: Decision[];
  candidates: Map<number, LinkTarget[]>;
};

const rule = (
  id: string,
  check: (i: MapInput) => string | null,
): Rule<MapInput> => ({
  id,
  level: 'B',
  enforce: ['C'],
  check: (i): Finding[] => {
    const message = check(i);
    return message ? [{ ruleId: id, level: 'B', message }] : [];
  },
});

export const mapRules: Rule<MapInput>[] = [
  rule('KM-01', (i) => {
    const bad = i.decisions.filter(
      (d) =>
        d.kind === 'existing' &&
        !(i.candidates.get(d.clusterId) ?? []).some((c) => c.url === d.url),
    );
    return bad.length
      ? `Cụm ${bad.map((d) => d.clusterId).join(', ')}: URL không nằm trong ứng viên của cụm`
      : null;
  }),
  rule('KM-02', (i) => {
    const bad = i.decisions.filter(
      (d) => d.kind === 'new' && !d.title?.trim(),
    );
    return bad.length
      ? `Cụm ${bad.map((d) => d.clusterId).join(', ')}: trang mới thiếu tiêu đề`
      : null;
  }),
  rule('KM-03', (i) => {
    const bad = i.decisions.filter((d) => !d.reason.trim());
    return bad.length
      ? `Cụm ${bad.map((d) => d.clusterId).join(', ')}: thiếu lý do`
      : null;
  }),
  rule('KM-04', (i) => {
    const expected = new Set(i.candidates.keys());
    const counts = new Map<number, number>();
    for (const decision of i.decisions)
      counts.set(decision.clusterId, (counts.get(decision.clusterId) ?? 0) + 1);
    const missing = [...expected].filter((id) => !counts.has(id));
    const duplicate = [...counts]
      .filter(([id, count]) => expected.has(id) && count > 1)
      .map(([id]) => id);
    const unknown = [...counts.keys()].filter((id) => !expected.has(id));
    const problems = [
      missing.length ? `thiếu ${missing.join(', ')}` : '',
      duplicate.length ? `lặp ${duplicate.join(', ')}` : '',
      unknown.length ? `id lạ ${unknown.join(', ')}` : '',
    ].filter(Boolean);
    return problems.length
      ? `Quyết định cụm không hợp lệ: ${problems.join('; ')}`
      : null;
  }),
];

/** What is kept when the AI still breaks a rule after the fix round: nothing is invented, the cluster waits. */
function toTarget(d: Decision | undefined, cands: LinkTarget[]): ClusterTarget {
  const reason = d?.reason.trim() || 'AI chưa đưa ra quyết định cho cụm này';
  if (d?.kind === 'existing') {
    const hit = cands.find((c) => c.url === d.url);
    if (hit) return { kind: 'existing', url: hit.url, title: hit.title, reason };
  }
  if (d?.kind === 'new' && d.title?.trim())
    return { kind: 'new', title: d.title.trim(), reason };
  return { kind: 'later', reason };
}

@Injectable()
export class MapService {
  constructor(
    private readonly repo: ResearchRepo,
    private readonly catalog: CatalogService,
    @Inject(AiCallService) private readonly ai: AiCallService,
  ) {}

  /** Clusters the user already set by hand are kept unless `overwriteEdited`. */
  async run(runId: number, overwriteEdited: boolean): Promise<MapResult> {
    const clusters = await this.repo.clusters(runId);
    if (clusters.length === 0) throw new NotFoundException('Lượt này chưa có cụm');
    const edited = clusters.filter((c) => c.target?.edited);
    const todo = overwriteEdited
      ? clusters
      : clusters.filter((c) => !c.target?.edited);
    const keywords = await this.repo.keywords(runId);
    let mapped = 0;
    for (let i = 0; i < todo.length; i += MAP_BATCH) {
      const batch = todo.slice(i, i + MAP_BATCH);
      const candidates = new Map<number, LinkTarget[]>();
      for (const c of batch) {
        const head = keywords.find((k) => k.id === effective(c.headKeywordId));
        const members = keywords
          .filter((k) => effective(k.clusterId) === c.id)
          .map((k) => k.text);
        const terms = [head?.text ?? effective(c.name), ...members];
        candidates.set(
          c.id,
          this.catalog.linkTargets(terms).slice(0, MAX_CANDIDATES),
        );
      }
      const ask = async (errors: string): Promise<MapInput> => {
        const out = await this.ai.call({
          task: 'km-map',
          tier: 'plan',
          promptFile: 'keyword-research/km-map.md',
          vars: {
            cac_cum: batch.map((c) => describe(c, candidates, keywords)).join('\n\n'),
            loi: errors || '(không có)',
          },
          schema: answer,
          temperature: 0.2,
          maxOutputTokens: 8_000,
          timeoutMs: 120_000,
        });
        return { decisions: out.decisions, candidates };
      };
      const { output } = await runWithFixes({
        input: await ask(''),
        rules: mapRules,
        judgeIds: [],
        cfg,
        textOf: () => '',
        judgeFn: () => Promise.resolve([]),
        fix: (_i, f) => ask(f.map((x) => x.message).join('\n')),
        maxFixes: 1,
      });
      for (const c of batch) {
        const d = output.decisions.find((x) => x.clusterId === c.id);
        const target = toTarget(d, candidates.get(c.id) ?? []);
        await this.repo.updateCluster(c.id, {
          target: aiValue(target, target.reason),
        });
        mapped++;
      }
    }
    return {
      mapped,
      skippedEdited: overwriteEdited ? 0 : edited.length,
      lostEdits: overwriteEdited ? edited.length : 0,
    };
  }

  /** A hand edit, or `null` to go back to the AI's answer. */
  async edit(
    clusterId: number,
    target: ClusterTarget | null,
    user: string,
  ): Promise<void> {
    const c = await this.repo.cluster(clusterId);
    if (!c?.target) throw new NotFoundException(`Cụm ${clusterId} chưa ghép trang`);
    await this.repo.updateCluster(clusterId, {
      target: {
        ...c.target,
        edited: target,
        editedBy: target ? user : null,
        editedAt: target ? new Date().toISOString() : null,
      },
    });
  }
}

function describe(
  c: ClusterRow,
  candidates: Map<number, LinkTarget[]>,
  keywords: { id: number; text: string; clusterId: unknown }[],
): string {
  const head = keywords.find((k) => k.id === effective(c.headKeywordId));
  const cands = candidates.get(c.id) ?? [];
  return [
    `Cụm ${c.id}: ${effective(c.name)} (từ chính: ${head?.text ?? '?'}; ý định: ${effective(c.intent) ?? 'chưa rõ'})`,
    cands.length
      ? cands.map((t) => `  - ${t.title} | ${t.url}`).join('\n')
      : '  (không có trang ứng viên)',
  ].join('\n');
}

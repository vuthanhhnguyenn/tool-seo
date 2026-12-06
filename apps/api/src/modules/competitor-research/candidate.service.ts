import { Injectable, NotFoundException } from '@nestjs/common';
import {
  effective,
  type AddManualCandidates,
  type AddManualCandidatesResult,
  type CandidateEvidence,
  type CandidateMetric,
  type Editable,
} from '@seo/shared';
import {
  cleanCandidatePhrase,
  extractKeywordCandidates,
  normalizeCandidateKey,
} from './candidate-extractor';
import { CompetitorRepo } from './competitor.repo';

function aiField<T>(ai: T, aiReason?: string): Editable<T> {
  return {
    ai,
    ...(aiReason ? { aiReason } : {}),
    edited: null,
    editedBy: null,
    editedAt: null,
  };
}

@Injectable()
export class CandidateService {
  constructor(private readonly repo: CompetitorRepo) {}

  /** Extracts sourced candidates from pages + classifications + domain keywords, preserving user edits. */
  async extractForRun(runId: number): Promise<number> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);

    const pages = await this.repo.pages(runId);
    const sections = await this.repo.sections(runId);
    const classifications = new Map(
      (await this.repo.classifications(runId)).map((c) => [c.pageId, c]),
    );
    const domainKeywords = await this.repo.domainKeywords(runId);

    const sectionsByPage = new Map<
      number,
      { tag: 'h1' | 'h2' | 'h3'; text: string }[]
    >();
    for (const s of sections) {
      const list = sectionsByPage.get(s.pageId) ?? [];
      list.push({ tag: s.tag, text: s.text });
      sectionsByPage.set(s.pageId, list);
    }

    const extracted = extractKeywordCandidates({
      seedKeyword: run.focusKeyword,
      secondaryKeywords: run.secondaryKeywords,
      pages: pages.map((p) => {
        const cls = classifications.get(p.id);
        return {
          id: p.id,
          url: p.url,
          domain: p.domain,
          title: p.title,
          snippet: p.snippet,
          h1: p.h1,
          position: p.position,
          crawlError: p.crawlError,
          kind: cls ? effective(cls.kind) : 'unknown',
          intent: cls ? effective(cls.intent) : null,
          sections: sectionsByPage.get(p.id) ?? [],
        };
      }),
      domainKeywords: domainKeywords.map((d) => ({
        keyword: d.keyword,
        rankGroup: d.rankGroup,
        rankAbsolute: d.rankAbsolute,
        searchVolume: d.searchVolume,
        url: d.url,
        title: d.title,
        provider: d.provider,
        fetchedAt: d.fetchedAt,
      })),
    });

    const existingByKey = new Map(
      (await this.repo.candidates(runId)).map((c) => [c.normalizedKey, c]),
    );

    for (const item of extracted) {
      const prev = existingByKey.get(item.normalizedKey);
      await this.repo.upsertCandidate({
        runId,
        normalizedKey: item.normalizedKey,
        keyword: prev
          ? { ...prev.keyword, ai: item.keyword }
          : aiField(item.keyword),
        variants: item.variants,
        evidence: item.evidence,
        metrics: item.metrics,
        intentHint: item.intentHint,
        intent: prev
          ? { ...prev.intent, ai: prev.intent.ai ?? item.intentHint }
          : aiField(item.intentHint),
        contentType: prev ? prev.contentType : aiField(null),
        decision: prev ? prev.decision : aiField('pending'),
      });
    }

    return extracted.length;
  }

  /** Adds user-supplied external keywords (deduplicated against existing candidates). */
  async addManual(
    runId: number,
    input: AddManualCandidates,
    user: string,
  ): Promise<AddManualCandidatesResult> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);

    const now = new Date().toISOString();
    const note = input.sourceNote?.trim() || 'Nhập tay';
    const existingByKey = new Map(
      (await this.repo.candidates(runId)).map((c) => [c.normalizedKey, c]),
    );
    const seenInBatch = new Set<string>();

    let added = 0;
    let merged = 0;
    let skipped = 0;

    for (const entry of input.keywords) {
      const cleaned = cleanCandidatePhrase(entry.keyword);
      const key = normalizeCandidateKey(cleaned);
      if (!key || key.length < 2 || seenInBatch.has(key)) {
        skipped++;
        continue;
      }
      seenInBatch.add(key);

      const prev = existingByKey.get(key);
      const newMetric: CandidateMetric[] =
        typeof entry.volume === 'number'
          ? [
              {
                name: 'search_volume',
                value: entry.volume,
                provider: 'manual',
                fetchedAt: now,
                url: null,
              },
            ]
          : [];

      if (prev) {
        const hasManualEv = prev.evidence.some((e) => e.source === 'manual');
        const nextEvidence: CandidateEvidence[] = hasManualEv
          ? prev.evidence
          : [
              ...prev.evidence,
              {
                id: `ev-${prev.evidence.length + 1}`,
                source: 'manual',
                text: `${note} (${user}): ${cleaned}`,
                url: null,
                domain: null,
                pageId: null,
                pageKind: null,
                pageIntent: null,
                serpPosition: null,
              },
            ];
        const nextMetrics =
          newMetric.length > 0 &&
          !prev.metrics.some(
            (m) => m.name === 'search_volume' && m.provider === 'manual',
          )
            ? [...prev.metrics, ...newMetric]
            : prev.metrics;
        const variants = [...new Set([...prev.variants, cleaned])];

        await this.repo.upsertCandidate({
          runId,
          normalizedKey: key,
          keyword: prev.keyword,
          variants,
          evidence: nextEvidence,
          metrics: nextMetrics,
          intentHint: prev.intentHint,
          intent: prev.intent,
          contentType: prev.contentType,
          decision: prev.decision,
        });
        merged++;
      } else {
        const evidence: CandidateEvidence[] = [
          {
            id: 'ev-1',
            source: 'manual',
            text: `${note} (${user}): ${cleaned}`,
            url: null,
            domain: null,
            pageId: null,
            pageKind: null,
            pageIntent: null,
            serpPosition: null,
          },
        ];
        await this.repo.upsertCandidate({
          runId,
          normalizedKey: key,
          keyword: aiField(cleaned),
          variants: [cleaned],
          evidence,
          metrics: newMetric,
          intentHint: null,
          intent: aiField(null),
          contentType: aiField(null),
          decision: aiField('pending'),
        });
        added++;
      }
    }

    return { added, merged, skipped };
  }
}

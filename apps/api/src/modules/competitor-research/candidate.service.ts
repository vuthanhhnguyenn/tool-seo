import {
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  effective,
  type AddManualCandidates,
  type AddManualCandidatesResult,
  type CandidateEvidence,
  type CandidateMetric,
  type Editable,
  type HupunaCoverage,
} from '@seo/shared';
import { CatalogService } from '../../core/catalog/catalog.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import type { KeywordToolClient } from '../../core/search/keywordtool.client';
import { mapLimit } from '../../core/search/pool';
import { KEYWORD_TOOL, VOLUME_STORE } from '../../core/search/search.module';
import { SuggestClient } from '../../core/search/suggest.client';
import type { VolumeStore } from '../../core/search/volume';
import {
  buildFreeSuggestQueries,
  cleanCandidatePhrase,
  extractKeywordCandidates,
  normalizeCandidateKey,
} from './candidate-extractor';
import { CompetitorRepo } from './competitor.repo';
import { matchHupunaContent } from './content-gap-matcher';
import { resolveRunTopicKeyword } from './run-topic';

/** Reads and writes of one keyword each: a few at once, not one after another over the network. */
const DB_CONCURRENT = 8;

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
  constructor(
    private readonly repo: CompetitorRepo,
    @Optional()
    @Inject(VOLUME_STORE)
    private readonly volumeStore: VolumeStore | null = null,
    @Optional()
    @Inject(KEYWORD_TOOL)
    private readonly keywordTool: Pick<
      KeywordToolClient,
      'suggestions'
    > | null = null,
    @Optional()
    @Inject(CatalogService)
    private readonly catalog: Partial<
      Pick<CatalogService, 'posts' | 'linkTargets'>
    > | null = null,
    @Optional()
    @Inject(SuggestClient)
    private readonly suggestClient: Pick<SuggestClient, 'query'> | null = null,
  ) {}

  private computeHupunaCoverage(keyword: string): HupunaCoverage | null {
    if (!this.catalog || typeof this.catalog.posts !== 'function') return null;
    try {
      const exactHits = this.catalog.posts(keyword);
      const relatedTargets =
        typeof this.catalog.linkTargets === 'function'
          ? this.catalog.linkTargets([keyword])
          : [];
      const seen = new Set<string>();
      const entries: { title: string; url: string }[] = [];
      for (const hit of exactHits) {
        if (!seen.has(hit.url)) {
          seen.add(hit.url);
          entries.push({ title: hit.title, url: hit.url });
        }
      }
      for (const target of relatedTargets) {
        if (!seen.has(target.url)) {
          seen.add(target.url);
          entries.push({ title: target.title, url: target.url });
        }
      }
      const match = matchHupunaContent(keyword, entries);
      return {
        covered: match.covered,
        status: match.status,
        matchScore: match.matchScore,
        matchedTitle: match.matchedTitle,
        matchedUrl: match.matchedUrl,
      };
    } catch {
      return null;
    }
  }

  /** Lấy volume miễn phí từ KeywordTool MCP (cache 7 ngày) + kho VolumeStore dùng chung với Nghiên cứu từ khóa. */
  private async fetchFreeVolumesMap(
    seedKeyword: string,
    keywords: string[],
  ): Promise<Map<string, { volume: number; fetchedAt: string }>> {
    const result = new Map<string, { volume: number; fetchedAt: string }>();
    const now = new Date().toISOString();

    if (this.keywordTool) {
      try {
        const ideas = await this.keywordTool.suggestions(seedKeyword);
        for (const idea of ideas) {
          if (typeof idea.volume === 'number' && idea.volume > 0) {
            const norm = normalizeCandidateKey(idea.text);
            if (norm) {
              result.set(norm, {
                volume: Math.round(idea.volume),
                fetchedAt: now,
              });
            }
            await this.volumeStore?.write(idea.text.toLowerCase(), {
              volume: Math.round(idea.volume),
              fetchedAt: now,
            });
          }
        }
      } catch {
        // Không làm gián đoạn trích xuất nếu KeywordTool giới hạn lượt
      }
    }

    if (this.volumeStore) {
      for (const kw of keywords) {
        const norm = normalizeCandidateKey(kw);
        if (!norm || result.has(norm)) continue;
        try {
          const cached =
            (await this.volumeStore.read(kw.toLowerCase())) ??
            (await this.volumeStore.read(norm));
          if (
            cached &&
            typeof cached.volume === 'number' &&
            cached.volume > 0
          ) {
            result.set(norm, {
              volume: Math.round(cached.volume),
              fetchedAt: cached.fetchedAt,
            });
          }
        } catch {
          // Bỏ qua lỗi đọc lẻ
        }
      }
    }

    return result;
  }

  /** Bổ sung volume miễn phí cho các từ khóa ứng viên hiện có của lượt chạy (không cần crawl lại). */
  async enrichFreeVolumes(
    runId: number,
  ): Promise<{ runId: number; enriched: number }> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);
    const list = await this.repo.candidates(runId);
    if (list.length === 0) return { runId, enriched: 0 };

    const freeVols = await this.fetchFreeVolumesMap(
      resolveRunTopicKeyword(run) || run.focusKeyword,
      list.map((c) => effective(c.keyword)),
    );
    let enriched = 0;
    for (const c of list) {
      if (c.metrics.some((m) => m.name === 'search_volume' && m.value > 0))
        continue;
      const found = freeVols.get(c.normalizedKey);
      if (!found) continue;
      const nextMetrics: CandidateMetric[] = [
        ...c.metrics,
        {
          name: 'search_volume',
          value: found.volume,
          provider: 'keywordtool',
          fetchedAt: found.fetchedAt,
          url: null,
        },
      ];
      await this.repo.upsertCandidate({
        runId,
        normalizedKey: c.normalizedKey,
        keyword: c.keyword,
        variants: c.variants,
        evidence: c.evidence,
        metrics: nextMetrics,
        intentHint: c.intentHint,
        intent: c.intent,
        contentType: c.contentType,
        decision: c.decision,
      });
      enriched += 1;
    }
    return { runId, enriched };
  }

  /**
   * Thu thập gợi ý tìm kiếm thực tế 100% miễn phí (Google Suggest + DuckDuckGo + KeywordTool MCP,
   * tắt Serper trả phí bằng serperBudget=0) để bổ sung từ khóa đuôi dài khi đối thủ có ít trang.
   */
  private async fetchFreeRelatedSuggestions(
    seedKeyword: string,
    extraPhrases: string[],
  ): Promise<{
    related: string[];
    volumes: Map<string, { volume: number; fetchedAt: string }>;
  }> {
    const relatedSet = new Map<string, string>();
    const volumes = new Map<string, { volume: number; fetchedAt: string }>();
    const cleanSeed = seedKeyword.trim();
    if (!cleanSeed) return { related: [], volumes };

    const addSuggestion = (text: string) => {
      const trimmed = text.trim();
      const norm = normalizeCandidateKey(trimmed);
      if (!norm || relatedSet.has(norm)) return;
      relatedSet.set(norm, trimmed);
    };

    const queries = buildFreeSuggestQueries(cleanSeed, extraPhrases);
    const deadlineAt = Date.now() + 4500;
    const now = new Date().toISOString();

    const tasks: Promise<void>[] = [];

    if (this.suggestClient) {
      for (const q of queries) {
        tasks.push(
          this.suggestClient
            .query(q, { deadlineAt, serperBudget: { remaining: 0 } })
            .then((ans) => {
              for (const item of ans.google ?? []) addSuggestion(item);
              for (const item of ans.ddg ?? []) addSuggestion(item);
            })
            .catch(() => {
              // Bỏ qua nếu Google/DDG Suggest tạm giới hạn
            }),
        );
      }
    }

    if (this.keywordTool) {
      tasks.push(
        this.keywordTool
          .suggestions(cleanSeed)
          .then(async (ideas) => {
            for (const idea of ideas) {
              addSuggestion(idea.text);
              if (typeof idea.volume === 'number' && idea.volume > 0) {
                const norm = normalizeCandidateKey(idea.text);
                if (norm) {
                  volumes.set(norm, {
                    volume: Math.round(idea.volume),
                    fetchedAt: now,
                  });
                }
                await this.volumeStore?.write(idea.text.toLowerCase(), {
                  volume: Math.round(idea.volume),
                  fetchedAt: now,
                });
              }
            }
          })
          .catch(() => {
            // Không làm gián đoạn trích xuất nếu KeywordTool lỗi
          }),
      );
    }

    await Promise.all(tasks);
    return { related: [...relatedSet.values()], volumes };
  }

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

    const competitorBrands = (() => {
      try {
        return loadRuleConfig().competitors;
      } catch {
        return [];
      }
    })();

    const topicSeed =
      run.researchMode === 'domain'
        ? (run.secondaryKeywords[0] ?? '')
        : run.focusKeyword;

    const crawledTitles = pages
      .filter((p) => Boolean(p.fetchedAt) && Boolean(p.title))
      .map((p) => p.title as string)
      .slice(0, 6);

    const { related: freeRelated, volumes: suggestVolumes } = topicSeed
      ? await this.fetchFreeRelatedSuggestions(topicSeed, crawledTitles)
      : {
          related: [],
          volumes: new Map<string, { volume: number; fetchedAt: string }>(),
        };

    const extracted = extractKeywordCandidates({
      seedKeyword: topicSeed,
      secondaryKeywords:
        run.researchMode === 'domain' ? [] : run.secondaryKeywords,
      competitorBrands,
      related: freeRelated,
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

    const freeVolumes = new Map(suggestVolumes);
    if (this.volumeStore) {
      const store = this.volumeStore;
      await mapLimit(extracted, DB_CONCURRENT, async (item) => {
        if (freeVolumes.has(item.normalizedKey)) return;
        try {
          const cached =
            (await store.read(item.keyword.toLowerCase())) ??
            (await store.read(item.normalizedKey));
          if (
            cached &&
            typeof cached.volume === 'number' &&
            cached.volume > 0
          ) {
            freeVolumes.set(item.normalizedKey, {
              volume: Math.round(cached.volume),
              fetchedAt: cached.fetchedAt,
            });
          }
        } catch {
          // Bỏ qua lỗi đọc lẻ
        }
      });
    }

    await mapLimit(extracted, DB_CONCURRENT, async (item) => {
      const prev = existingByKey.get(item.normalizedKey);
      const hasVol = item.metrics.some(
        (m) => m.name === 'search_volume' && m.value > 0,
      );
      const freeVol = hasVol ? undefined : freeVolumes.get(item.normalizedKey);
      const mergedMetrics: CandidateMetric[] = freeVol
        ? [
            ...item.metrics,
            {
              name: 'search_volume',
              value: freeVol.volume,
              provider: 'keywordtool',
              fetchedAt: freeVol.fetchedAt,
              url: null,
            },
          ]
        : item.metrics;

      await this.repo.upsertCandidate({
        runId,
        normalizedKey: item.normalizedKey,
        keyword: prev
          ? { ...prev.keyword, ai: item.keyword }
          : aiField(item.keyword),
        variants: item.variants,
        evidence: item.evidence,
        metrics: mergedMetrics,
        intentHint: item.intentHint,
        intent: prev
          ? { ...prev.intent, ai: prev.intent.ai ?? item.intentHint }
          : aiField(item.intentHint),
        contentType: prev ? prev.contentType : aiField(null),
        decision: prev ? prev.decision : aiField('pending'),
        hupunaCoverage: this.computeHupunaCoverage(item.keyword),
      });
    });

    await this.repo.deleteStaleUneditedCandidates(
      runId,
      extracted.map((item) => item.normalizedKey),
    );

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

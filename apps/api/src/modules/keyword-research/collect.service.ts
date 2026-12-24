// Step 2: seeds and real search suggestions, then a few AI
// additions that are checked against the suggestions.
import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { CatalogService } from '../../core/catalog/catalog.service';
import { AiCallService } from '../../core/llm/ai-call.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runWithFixes } from '../../core/rules/engine/fix-loop';
import { runRules } from '../../core/rules/engine/runner';
import { type ExpandInput, expandRules, onTopic } from './rules/expand.rules';
import { preflightRules } from './rules/preflight.rules';
import { runScope } from './scope';
import { addsMarks, dedupe, newProductFlag, normKey } from './keyword';
import { aiValue, ResearchRepo } from './research.repo';
import { mapLimit } from '../../core/search/pool';
import type {
  SuggestClient,
  SuggestSource,
} from '../../core/search/suggest.client';
import type { VolumeStore } from '../../core/search/volume';
import type {
  KeywordIdea,
  KeywordToolClient,
} from '../../core/search/keywordtool.client';

const PROMPTS = ['keyword-research/kw-expand.md'];
const NO_AREA = 'Chưa có. Vì vậy không sinh từ theo địa danh.';
const answer = z.object({
  variants: z.array(z.object({ text: z.string() })),
});
const cfg = loadRuleConfig();
const MAX_SUGGESTIONS = 200;
const MAX_ADDITIONS = 10;
// Hard cap per run; the configured available budget defaults to zero.
const MAX_SERPER_FALLBACK_CALLS = 10;
const MAX_TOOL_SEEDS = 5;
/** Keyword Tool returns hundreds per seed; each kept word is judged by the AI. */
const MAX_TOOL_IDEAS = 100;
// Buying words and the question forms people type; Google fills in the rest.
const SUFFIXES = ['', ' giá', ' mua', ' loại', ' là gì', ' loại nào'];
const AUTOCOMPLETE_DEADLINE_MS = 15_000;
const COLLECTION_DEADLINE_MS = 25_000;
const SOURCES = [
  ['google', 'Google'],
  ['ddg', 'DuckDuckGo'],
] as const;
export const NOT_SEEN = 'AI đề xuất, chưa thấy ai gõ';

function uniqueAutocompleteQueries(queries: string[]): string[] {
  const seen = new Set<string>();
  return queries.filter((query) => {
    const key = normKey(query);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function resolveByDeadline<T>(
  promise: Promise<T>,
  deadlineAt: number,
  fallback: T,
): Promise<T> {
  const remaining = deadlineAt - Date.now();
  if (remaining <= 0) {
    void promise.catch(() => undefined);
    return Promise.resolve(fallback);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), remaining);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

export type CatalogReaderPort = Pick<
  CatalogService,
  'products' | 'groups' | 'company'
>;

/** Product names and attributes, shown to the AI as reference. */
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
    private readonly volumeStore: VolumeStore | null = null,
    private readonly suggest: Pick<SuggestClient, 'query'> | null = null,
    private readonly tool: Pick<KeywordToolClient, 'suggestions'> | null = null,
    private readonly serperCreditBudget = 0,
  ) {}

  /** Google autocomplete ideas from Keyword Tool that still name a seed product. */
  private async fromTool(
    runId: number,
    seeds: string[],
    deadlineAt: number,
    onIdeas?: (ideas: KeywordIdea[]) => Promise<void>,
  ): Promise<KeywordIdea[]> {
    if (!this.tool) return [];
    const found = new Map<string, KeywordIdea>();
    let total = 0;
    // At most one lookup per supported seed; stop before starting work past the deadline.
    const activeSeeds = uniqueAutocompleteQueries(seeds).slice(
      0,
      MAX_TOOL_SEEDS,
    );
    if (activeSeeds.length === 0) return [];
    const perSeedLimit = Math.ceil(MAX_TOOL_IDEAS / activeSeeds.length);
    for (const seed of activeSeeds) {
      if (Date.now() >= deadlineAt) break;
      let ideas: KeywordIdea[];
      try {
        ideas = await this.tool.suggestions(seed, deadlineAt);
        if (Date.now() >= deadlineAt) break;
        total += ideas.length;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await this.repo.note(runId, `Không lấy được Keyword Tool: ${reason}`);
        if (Date.now() >= deadlineAt) break;
        continue;
      }

      const changed = new Map<string, KeywordIdea>();
      let acceptedForSeed = 0;
      for (const idea of ideas) {
        const key = normKey(idea.text);
        const held = found.get(key);
        if (held) {
          const updated = {
            ...held,
            text: addsMarks(idea.text, held.text) ? idea.text : held.text,
            volume: held.volume ?? idea.volume,
          };
          if (updated.text !== held.text || updated.volume !== held.volume) {
            found.set(key, updated);
            changed.set(key, updated);
          }
          continue;
        }
        if (
          acceptedForSeed >= perSeedLimit ||
          found.size >= MAX_TOOL_IDEAS ||
          !onTopic(idea.text, seeds.join(','))
        )
          continue;
        found.set(key, idea);
        changed.set(key, idea);
        acceptedForSeed += 1;
      }
      if (changed.size > 0) await onIdeas?.([...changed.values()]);
    }
    // Words with a volume first, then in the order they came.
    const kept = [...found.values()]
      .sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1))
      .slice(0, MAX_TOOL_IDEAS);
    if (total)
      await this.repo.note(
        runId,
        `Keyword Tool gợi ý ${total} từ, giữ ${kept.length} từ đúng chủ đề`,
      );
    const fetchedAt = new Date().toISOString();
    for (const i of kept) {
      if (Date.now() >= deadlineAt) break;
      if (i.volume !== null)
        await this.volumeStore?.write(i.text.toLowerCase(), {
          volume: i.volume,
          fetchedAt,
        });
    }
    return kept;
  }

  /** What autocomplete sources suggest around each seed, taking turns between queries. */
  private async fromSuggestions(
    runId: number,
    seeds: string[],
    deadlineAt: number,
    serperBudget: { remaining: number },
  ) {
    const client = this.suggest;
    if (!client || Date.now() >= deadlineAt) return [];
    // Cycle through suffixes first so every seed gets its core variants before
    // any seed receives the next expansion.
    const queries = uniqueAutocompleteQueries(
      SUFFIXES.flatMap((suffix) => seeds.map((seed) => `${seed}${suffix}`)),
    );
    // Two queries at a time, each asking both sources: four requests in flight.
    const answers = await mapLimit(queries, 2, (q) =>
      client.query(q, { deadlineAt, serperBudget, separateSerper: true }),
    );
    for (const [source, name] of SOURCES)
      if (answers.some((a) => a[source] === null))
        await this.repo.note(runId, `Gợi ý ${name} có lượt không trả lời`);
    const found = new Map<
      string,
      { text: string; seen: Set<SuggestSource>; serperSeen: boolean }
    >();
    for (let row = 0; row < 10; row++)
      for (const answer of answers)
        for (const [source] of SOURCES) {
          const text = answer[source]?.[row];
          if (!text) continue;
          const key = normKey(text);
          const held = found.get(key);
          if (held) {
            held.seen.add(source);
            if (addsMarks(text, held.text)) held.text = text;
          } else if (found.size < MAX_SUGGESTIONS)
            found.set(key, {
              text,
              seen: new Set([source]),
              serperSeen: false,
            });
        }
    for (let row = 0; row < 10; row++)
      for (const answer of answers) {
        const text = answer.serper?.[row];
        if (!text) continue;
        const key = normKey(text);
        const held = found.get(key);
        if (held) {
          held.serperSeen = true;
          if (addsMarks(text, held.text)) held.text = text;
        } else if (found.size < MAX_SUGGESTIONS)
          found.set(key, { text, seen: new Set(), serperSeen: true });
      }
    return [...found.values()].map((f) => ({
      text: f.text,
      source: 'suggest' as const,
      seenIn: [...f.seen],
      serperSeen: f.serperSeen,
    }));
  }

  /** Sources whose suggestions contain this keyword or a longer form of it. */
  private async seenIn(
    text: string,
    deadlineAt: number,
    serperBudget: { remaining: number },
  ): Promise<{ seenIn: SuggestSource[]; serperSeen: boolean }> {
    if (!this.suggest || Date.now() >= deadlineAt)
      return { seenIn: [], serperSeen: false };
    const answer = await this.suggest.query(text, {
      deadlineAt,
      serperBudget,
      separateSerper: true,
    });
    const key = `${normKey(text)} `;
    return {
      seenIn: SOURCES.map(([source]) => source).filter((source) =>
        answer[source]?.some((s) => `${normKey(s)} `.startsWith(key)),
      ),
      serperSeen: Boolean(
        answer.serper?.some((s) => `${normKey(s)} `.startsWith(key)),
      ),
    };
  }

  /** One AI call for the whole run, asked only for what the real searches miss. */
  private async fromAi(
    runId: number,
    seeds: string[],
    known: string[],
    products: ReturnType<CatalogReaderPort['products']>,
    newProduct: boolean,
    deadlineAt: number,
  ): Promise<string[]> {
    const company = this.catalog.company();
    const base: ExpandInput = {
      seed: seeds.join(', '),
      variants: [],
      productFacts: productFacts(products),
      deliveryAreas: company.deliveryAreas,
      competitors: company.competitors,
    };
    try {
      const ask = async (errors: string) => {
        const remaining = deadlineAt - Date.now();
        if (remaining <= 0)
          throw new Error('Hết thời gian thu thập trước khi gọi AI');
        const out = await this.ai.call({
          task: 'kw-expand',
          researchRunId: runId,
          tier: 'cluster',
          promptFile: 'keyword-research/kw-expand.md',
          vars: {
            tu_goc: seeds.join('\n'),
            da_co: known.join('\n') || '(chưa có)',
            san_pham: base.productFacts.join('\n'),
            khu_vuc: company.deliveryAreas.join(', ') || NO_AREA,
            san_pham_moi: newProductFlag(newProduct),
            loi: errors || '(không có)',
          },
          schema: answer,
          temperature: 0.7,
          timeoutMs: Math.min(60_000, remaining),
        });
        return {
          ...base,
          variants: out.variants.map((v) => ({ ...v, source: 'ai' as const })),
        };
      };
      const { output, report } = await runWithFixes({
        input: await ask(''),
        rules: expandRules,
        judgeIds: [],
        cfg,
        textOf: () => '',
        judgeFn: () => Promise.resolve([]),
        fix: (input, findings) =>
          Date.now() >= deadlineAt
            ? Promise.resolve(input)
            : ask(findings.map((f) => `${f.quote}: ${f.message}`).join('\n')),
      });
      const bad = new Set(report.findings.map((f) => f.quote));
      await this.repo.note(
        runId,
        ...report.findings.map(
          (f) => `Bỏ biến thể "${f.quote}" (${f.ruleId}: ${f.message})`,
        ),
      );
      const have = new Set(known.map(normKey));
      return uniqueAutocompleteQueries(
        output.variants
          .filter((v) => !bad.has(v.text))
          .map((v) => v.text.trim())
          .filter((t) => !have.has(normKey(t))),
      ).slice(0, MAX_ADDITIONS);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await this.repo.note(runId, `AI không đề xuất thêm được từ: ${reason}`);
      return [];
    }
  }

  async collect(
    runId: number,
    onKeywordsSaved?: () => Promise<void>,
  ): Promise<void> {
    const startedAt = Date.now();
    const collectionDeadlineAt = startedAt + COLLECTION_DEADLINE_MS;
    const run = await this.repo.run(runId);
    if (!run) throw new Error(`Không có lượt chạy ${runId}`);
    const { products, whole } = runScope(this.catalog, run.groupId);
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
    await this.repo.note(
      runId,
      ...pre.findings.map((f) => `${f.ruleId}: ${f.message}`),
    );

    await this.repo.progress(runId, 2, 'Đang lấy gợi ý tìm kiếm');
    // Saves take turns, so two sources never read the same list and both add a word.
    let saving: Promise<void> = Promise.resolve();
    const save = (
      items: {
        text: string;
        source: 'seed' | 'suggest';
        seenIn?: ('google' | 'ddg')[];
      }[],
    ) => {
      saving = saving.then(async () => {
        const known = new Map(
          (await this.repo.keywords(runId)).map((k) => [normKey(k.text), k]),
        );
        // A later source may spell a held word with its marks.
        for (const item of items) {
          const held = known.get(normKey(item.text));
          if (held && held.source !== 'seed' && addsMarks(item.text, held.text))
            await this.repo.updateKeyword(held.id, { text: item.text });
        }
        await this.repo.addKeywords(
          runId,
          items.filter((item) => !known.has(normKey(item.text))),
        );
      });
      return saving;
    };
    await save(run.seeds.map((text) => ({ text, source: 'seed' as const })));
    const autocompleteDeadlineAt = Math.min(
      Date.now() + AUTOCOMPLETE_DEADLINE_MS,
      collectionDeadlineAt,
    );
    const credits = Math.min(this.serperCreditBudget, MAX_SERPER_FALLBACK_CALLS);
    const serperBudget = { remaining: credits, cacheHits: 0, retries: 0 };
    const suggestedPromise = resolveByDeadline(
      this.fromSuggestions(
        runId,
        run.seeds,
        autocompleteDeadlineAt,
        serperBudget,
      ),
      autocompleteDeadlineAt,
      [],
    ).then(async (items) => {
      // Serper is kept distinct in memory; the persisted seenIn contract only
      // represents Google and DuckDuckGo today.
      await save(
        items.map((item) => ({
          text: item.text,
          source: item.source,
          seenIn: item.seenIn,
        })),
      );
      await this.repo.progress(
        runId,
        12,
        `Google và DuckDuckGo gợi ý ${items.length} từ`,
      );
      await onKeywordsSaved?.();
      return items;
    });
    const saveToolIdeas = async (ideas: KeywordIdea[]) => {
      await save(
        ideas.map((i) => ({
          text: i.text,
          source: 'suggest' as const,
          seenIn: ['google' as const],
        })),
      );
      await this.repo.progress(
        runId,
        20,
        `Keyword Tool gợi ý thêm ${ideas.length} từ`,
      );
      await onKeywordsSaved?.();
    };
    const toolPromise = resolveByDeadline(
      this.fromTool(runId, run.seeds, collectionDeadlineAt, saveToolIdeas),
      collectionDeadlineAt,
      [],
    );
    const aiPromise = resolveByDeadline(
      this.fromAi(
        runId,
        run.seeds,
        run.seeds,
        products,
        run.newProduct,
        collectionDeadlineAt,
      ),
      collectionDeadlineAt,
      [],
    ).then(async (words) => {
      await this.repo.progress(
        runId,
        25,
        `AI đề xuất thêm ${words.length} từ`,
      );
      return words;
    });
    const [suggested, additions] = await Promise.all([
      suggestedPromise,
      aiPromise,
    ]);
    const seenByKey = new Map(
      suggested.map((s) => [normKey(s.text), s.seenIn]),
    );
    const found = dedupe<{ text: string; source: 'seed' | 'suggest' }>([
      ...run.seeds.map((text) => ({ text, source: 'seed' as const })),
      ...suggested,
    ]).map((k) => ({
      text: k.text,
      source: k.source,
      seenIn: seenByKey.get(normKey(k.text)) ?? [],
    }));
    const have = new Set(
      (await this.repo.keywords(runId)).map((k) => normKey(k.text)),
    );
    await save(found.filter((k) => !have.has(normKey(k.text))));
    const candidates = uniqueAutocompleteQueries(additions).slice(0, MAX_ADDITIONS);
    await this.repo.progress(
      runId,
      35,
      `Đang kiểm tra ${candidates.length} từ AI đề xuất có người tìm không`,
    );
    const checked = await resolveByDeadline(
      mapLimit(
        candidates,
        2,
        async (text) => ({
          text,
          source: 'ai' as const,
          ...(await this.seenIn(text, autocompleteDeadlineAt, serperBudget)),
        }),
      ),
      autocompleteDeadlineAt,
      candidates.map((text) => ({
        text, source: 'ai' as const, seenIn: [] as SuggestSource[], serperSeen: false,
      })),
    );
    const known = new Set(
      (await this.repo.keywords(runId)).map((k) => normKey(k.text)),
    );
    const fresh = dedupe(checked).filter((k) => !known.has(normKey(k.text)));
    await this.repo.addKeywords(
      runId,
      fresh
        .filter((k) => k.seenIn.length > 0)
        .map((item) => ({
          text: item.text,
          source: item.source,
          seenIn: item.seenIn,
        })),
    );
    // Nobody was seen typing these, so only the user may keep them.
    // Serper-only verification remains reviewable because the current schema
    // cannot persist Serper in seenIn without widening its provider enum.
    const unseen = fresh.filter((k) => k.seenIn.length === 0);
    await this.repo.addKeywords(
      runId,
      unseen.map((item) => ({
        text: item.text,
        source: item.source,
        seenIn: item.seenIn,
      })),
      'review',
    );
    await onKeywordsSaved?.();

    // Keyword Tool persists each seed as it arrives and must not delay AI verification.
    const fromTool = await toolPromise;
    const unseenKeys = new Set(unseen.map((k) => normKey(k.text)));
    const volumeOf = new Map(
      fromTool.map((i) => [normKey(i.text), i.volume] as const),
    );
    for (const k of await this.repo.keywords(runId)) {
      const volume = volumeOf.get(normKey(k.text));
      if (volume !== undefined && volume !== null)
        await this.repo.updateKeyword(k.id, { volume });
      if (unseenKeys.has(normKey(k.text)))
        await this.repo.updateKeyword(k.id, {
          status: aiValue('review', NOT_SEEN),
          groupId: aiValue<number | null>(whole ? null : run.groupId),
          reason: NOT_SEEN,
        });
    }
    await this.repo.note(
      runId,
      `Thời gian: thu thập ${Math.floor((Date.now() - startedAt) / 1000)} giây`,
    );
    Logger.log({
      researchRunId: runId,
      step: 'collect',
      durationMs: Date.now() - startedAt,
      cacheHits: serperBudget.cacheHits,
      retries: serperBudget.retries,
      serperCalls: credits - serperBudget.remaining,
      // Billing and human relevance labels cannot be inferred from requests.
      creditsCharged: null,
      cost: null,
      usefulKeywords: null,
      suggestions: suggested.length,
      awaitingReview: unseen.length,
    }, CollectService.name);
    await this.repo.setStatus(runId, 'filtering');
  }
}

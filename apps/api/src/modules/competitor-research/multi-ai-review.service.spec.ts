import { withRunModels } from '../../core/llm/run-models';
import { loadEnv } from '../../core/config/env';
import type { LlmProvider, ProviderConfig } from '../../core/llm/llm.type';
import { testMongo } from '../../core/db/testing';
import { fakeCatalog } from '../keyword-research/testing';
import { CandidateService } from './candidate.service';
import { CompetitorRepo } from './competitor.repo';
import { MultiAiReviewService } from './multi-ai-review.service';

describe('MultiAiReviewService', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeEach(async () => {
    mongo = await testMongo();
  });

  afterEach(async () => {
    await mongo.close();
  });

  const makeEnv = (overrides: Record<string, string> = {}) =>
    loadEnv({
      API_KEY: 'a'.repeat(32),
      CLAUDE_API: 'claude-key',
      GROQ_API_KEY: 'groq-key',
      OPENROUTER_API_KEY: '',
      MONGODB_URI: 'mongodb://test',
      ...overrides,
    });

  async function seedRunWithCandidate(repo: CompetitorRepo) {
    const run = await repo.createRun({
      clusterId: null,
      researchMode: 'keyword',
      clusterName: 'hộp carton',
      intent: null,
      focusKeyword: 'hộp carton đóng hàng',
      secondaryKeywords: [],
      status: 'done',
      selectedUrls: ['https://rival.vn/hop-carton'],
      startedBy: 'dev@hupuna.com',
    });
    await repo.replaceSerpPages(run.id, [
      {
        url: 'https://rival.vn/hop-carton',
        domain: 'rival.vn',
        title: 'Hộp carton đóng hàng giá sỉ',
        snippet: 'Chuyên hộp carton',
        position: 1,
      },
    ]);
    await new CandidateService(repo).extractForRun(run.id);
    return { run, candidates: await repo.candidates(run.id) };
  }

  it('calls configured providers independently in parallel and computes consensus', async () => {
    const db = mongo.db;
    const repo = new CompetitorRepo(db, mongo.client);
    const { run, candidates } = await seedRunWithCandidate(repo);
    const svc = new MultiAiReviewService(
      makeEnv(),
      db,
      repo,
      fakeCatalog() as never,
    );

    const calledProviders: string[] = [];
    svc.providerFactory = (cfg: ProviderConfig): LlmProvider => ({
      generate: jest.fn(async () => {
        calledProviders.push(cfg.name);
        return {
          model: `${cfg.name}/lite`,
          text: JSON.stringify({
            items: candidates.map((c) => ({
              candidateId: c.id,
              verdict: 'fit',
              productFit: 'high',
              businessFit: 'high',
              intent: 'transactional',
              contentType: 'product_page',
              reason: `Khớp catalog Hupuna từ ${cfg.name}`,
              evidenceIds: ['ev-1', 'ev-fake-999'], // fake id must be stripped
            })),
          }),
        };
      }),
    });

    const est = await svc.estimate(run.id);
    expect(est.independent).toBe(true);
    expect(est.providers.map((p) => p.name)).toEqual(['claude', 'groq']);
    expect(est.missingProviders).toEqual(['opencode', 'gemini', 'openrouter']);

    const round = await repo.createReviewRound({
      runId: run.id,
      providers: est.providers,
      candidateCount: est.candidateCount,
      plannedCalls: est.plannedCalls,
      startedBy: 'dev@hupuna.com',
    });

    const finished = await svc.runRound(run.id, round.id);
    expect(calledProviders.sort()).toEqual(['claude', 'groq']);
    expect(finished.status).toBe('done');
    expect(finished.calls).toHaveLength(2);

    const reviews =
      (await repo.reviewsForRound(round.id)).get(candidates[0].id) ?? [];
    expect(reviews).toHaveLength(2);
    expect(reviews[0].evidenceIds).toEqual(['ev-1']);
    expect((await repo.candidateById(candidates[0].id))?.consensus?.state).toBe(
      'consensus',
    );
  });

  it("lets two of the owner's Claude models score when the run uses their account", async () => {
    const db = mongo.db;
    const repo = new CompetitorRepo(db, mongo.client);
    const { run, candidates } = await seedRunWithCandidate(repo);
    const asked: string[] = [];
    const prompts: string[] = [];
    const owner = {
      generate: (model: string, req: { prompt: string }) => {
        asked.push(model);
        prompts.push(req.prompt);
        return Promise.resolve({
          model: `claude-cli/${model}`,
          text: JSON.stringify({
            items: candidates.map((c) => ({
              candidateId: c.id,
              verdict: 'fit',
              productFit: 'high',
              businessFit: 'high',
              intent: 'commercial',
              contentType: 'blog',
              reason: 'Đúng loại hàng của từ khóa gốc [ev-1].',
              evidenceIds: ['ev-1'],
            })),
          }),
        });
      },
    };
    const svc = new MultiAiReviewService(
      makeEnv(),
      db,
      repo,
      fakeCatalog() as never,
      null,
      owner as never,
      { note: () => Promise.resolve('Sản phẩm mới') } as never,
    );
    svc.providerFactory = () => {
      throw new Error('không được dùng khóa chung');
    };
    await withRunModels({ claude: 'sonnet' }, async () => {
      const est = await svc.estimate(run.id);
      expect(est.warning).toContain('không tốn khóa API');
      const round = await repo.createReviewRound({
        runId: run.id,
        providers: est.providers,
        candidateCount: est.candidateCount,
        plannedCalls: est.plannedCalls,
        startedBy: 'dev@hupuna.com',
      });
      expect((await svc.runRound(run.id, round.id)).status).toBe('done');
    });
    expect(asked.sort()).toEqual(['opus', 'sonnet']);
    expect(prompts[0]).toContain('Sản phẩm mới');
  });

  it('handles partial provider failure and invalid JSON without pretending consensus', async () => {
    const db = mongo.db;
    const repo = new CompetitorRepo(db, mongo.client);
    const { run, candidates } = await seedRunWithCandidate(repo);
    const svc = new MultiAiReviewService(
      makeEnv({ OPENROUTER_API_KEY: 'or-key' }),
      db,
      repo,
      fakeCatalog() as never,
    );

    svc.providerFactory = (cfg: ProviderConfig): LlmProvider => ({
      generate: jest.fn(async () => {
        if (cfg.name === 'groq') throw new Error('429 rate limit');
        if (cfg.name === 'openrouter') {
          return { model: 'openrouter/lite', text: 'not-valid-json' };
        }
        return {
          model: 'claude/lite',
          text: JSON.stringify({
            items: candidates.map((c) => ({
              candidateId: c.id,
              verdict: 'fit',
              productFit: 'high',
              businessFit: 'medium',
              intent: 'commercial',
              contentType: 'blog',
              reason: 'Phù hợp sản phẩm hộp carton [ev-1].',
              evidenceIds: ['ev-1'],
            })),
          }),
        };
      }),
    });

    const est = await svc.estimate(run.id);
    const round = await repo.createReviewRound({
      runId: run.id,
      providers: est.providers,
      candidateCount: est.candidateCount,
      plannedCalls: est.plannedCalls,
      startedBy: 'dev@hupuna.com',
    });

    const finished = await svc.runRound(run.id, round.id);
    expect(finished.status).toBe('partial');
    expect(finished.calls.find((c) => c.provider === 'groq')?.status).toBe(
      'failed',
    );
    expect(
      finished.calls.find((c) => c.provider === 'openrouter')?.status,
    ).toBe('invalid');
    expect((await repo.candidateById(candidates[0].id))?.consensus?.state).toBe(
      'single',
    );
    expect(
      (await repo.candidateById(candidates[0].id))?.consensus?.needsReview,
    ).toBe(true);
  });
});

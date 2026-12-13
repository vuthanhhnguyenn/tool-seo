jest.mock('@nestjs/bullmq', () => ({
  InjectQueue:
    (name: string): ParameterDecorator =>
    (target, _key, index) => {
      const existing =
        (Reflect.getMetadata('self:paramtypes', target) as
          { index: number; param: string }[] | undefined) ?? [];
      Reflect.defineMetadata(
        'self:paramtypes',
        [...existing, { index, param: `BullQueue_${name}` }],
        target,
      );
    },
  getQueueToken: (name: string) => `BullQueue_${name}`,
}));

import { getQueueToken } from '@nestjs/bullmq';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';

jest.setTimeout(60_000);
import { ensureIndexes } from '../src/core/db/indexes';
import { testMongo } from '../src/core/db/testing';
import { COMPETITOR_QUEUE } from '../src/core/jobs/queues';
import { CandidateService } from '../src/modules/competitor-research/candidate.service';
import { ComparisonService } from '../src/modules/competitor-research/comparison.service';
import { CompetitorController } from '../src/modules/competitor-research/competitor.controller';
import { CompetitorRepo } from '../src/modules/competitor-research/competitor.repo';
import { CompetitorService } from '../src/modules/competitor-research/competitor.service';
import { COMPETITOR_INDEXES } from '../src/modules/competitor-research/db/collections';
import { DomainKeywordsService } from '../src/modules/competitor-research/domain-keywords.service';
import { HandoffClient } from '../src/modules/competitor-research/handoff.client';
import { InsightService } from '../src/modules/competitor-research/insight.service';
import { MultiAiReviewService } from '../src/modules/competitor-research/multi-ai-review.service';
import { ReferenceOutlineService } from '../src/modules/competitor-research/reference-outline.service';
import { SemanticKeywordsService } from '../src/modules/competitor-research/semantic-keywords.service';
import { SerpDiscoveryService } from '../src/modules/competitor-research/serp-discovery.service';

/**
 * E2E test luồng nghiệp vụ chính của module Competitor Research:
 * HTTP (NestJS + Supertest) -> Controller -> Service -> Repo -> MongoDB (in-memory).
 */
describe('Competitor Research (E2E)', () => {
  let app: INestApplication<App>;
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeAll(async () => {
    mongo = await testMongo();
    await ensureIndexes(mongo.db, COMPETITOR_INDEXES);

    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const queueMock = { add: jest.fn().mockResolvedValue({ id: 'job-e2e-1' }) };

    const moduleRef = await Test.createTestingModule({
      controllers: [CompetitorController],
      providers: [
        { provide: CompetitorRepo, useValue: repo },
        { provide: getQueueToken(COMPETITOR_QUEUE), useValue: queueMock },
        { provide: HandoffClient, useValue: { get: jest.fn() } },
        { provide: SerpDiscoveryService, useValue: { discover: jest.fn() } },
        { provide: ComparisonService, useValue: { compute: jest.fn() } },
        { provide: InsightService, useValue: { generate: jest.fn() } },
        { provide: DomainKeywordsService, useValue: { fetch: jest.fn() } },
        {
          provide: MultiAiReviewService,
          useValue: { estimate: jest.fn(), start: jest.fn() },
        },
        {
          provide: ReferenceOutlineService,
          useValue: { generate: jest.fn() },
        },
        {
          provide: SemanticKeywordsService,
          useValue: {
            getOrExtractLsi: jest.fn(),
            generateSemantic: jest.fn(),
            update: jest.fn(),
          },
        },
        CandidateService,
        CompetitorService,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use((req: { userEmail?: string }, _res: unknown, next: () => void) => {
      req.userEmail = 'e2e-tester@hupuna.com';
      next();
    });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await mongo.close();
  });

  it('completes main flow: create direct run -> add manual keywords -> review/approve -> workspace -> approved handoff', async () => {
    // 1. Tạo run trực tiếp theo từ khóa
    const createRes = await request(app.getHttpServer())
      .post('/competitors/runs/direct')
      .send({ mode: 'keyword', query: 'màng pe' })
      .expect(201);

    const run = createRes.body as {
      id: number;
      focusKeyword: string;
      status: string;
    };
    expect(run.id).toBeGreaterThan(0);
    expect(run.focusKeyword).toBe('màng pe');
    expect(run.status).toBe('awaiting_selection');

    // 2. Xác nhận run xuất hiện trong danh sách và detail
    const listRes = await request(app.getHttpServer())
      .get('/competitors/runs?limit=10&offset=0')
      .expect(200);
    const listBody = listRes.body as { items: { id: number }[]; total: number };
    expect(listBody.total).toBe(1);
    expect(listBody.items[0]?.id).toBe(run.id);

    await request(app.getHttpServer())
      .get(`/competitors/runs/${run.id}`)
      .expect(200);

    // 3. Thêm từ khóa thủ công (bên ngoài) vào run
    const addRes = await request(app.getHttpServer())
      .post(`/competitors/runs/${run.id}/candidates/manual`)
      .send({
        keywords: [
          { keyword: 'màng pe quấn pallet', volume: 1200 },
          { keyword: 'màng pe giá sỉ', volume: null },
        ],
        sourceNote: 'Từ file nghiên cứu ngoài',
      })
      .expect(201);
    const addBody = addRes.body as {
      added: number;
      merged: number;
      skipped: number;
    };
    expect(addBody.added).toBe(2);
    expect(addBody.merged).toBe(0);
    expect(addBody.skipped).toBe(0);

    // 4. Lấy danh sách ứng viên
    const candRes = await request(app.getHttpServer())
      .get(`/competitors/runs/${run.id}/candidates?limit=20&offset=0`)
      .expect(200);
    const candBody = candRes.body as {
      total: number;
      items: { id: number; keyword: { ai: string } }[];
    };
    expect(candBody.total).toBe(2);
    const [first, second] = candBody.items;
    expect(first).toBeDefined();
    expect(second).toBeDefined();

    // 5. Duyệt 1 từ khóa qua PATCH và loại 1 từ khóa qua bulk-decision
    const patchRes = await request(app.getHttpServer())
      .patch(`/competitors/candidates/${first.id}`)
      .send({ decision: 'approved', intent: 'commercial' })
      .expect(200);
    const patched = patchRes.body as {
      decision: { edited: string };
      intent: { edited: string };
    };
    expect(patched.decision.edited).toBe('approved');
    expect(patched.intent.edited).toBe('commercial');

    await request(app.getHttpServer())
      .post(`/competitors/runs/${run.id}/candidates/bulk-decision`)
      .send({ ids: [second.id], decision: 'rejected' })
      .expect(201);

    // 6. Kiểm tra workspace phản ánh đúng thống kê
    const wsRes = await request(app.getHttpServer())
      .get(`/competitors/runs/${run.id}/workspace`)
      .expect(200);
    const ws = wsRes.body as {
      candidateStats: {
        total: number;
        approved: number;
        rejected: number;
      };
    };
    expect(ws.candidateStats.total).toBe(2);
    expect(ws.candidateStats.approved).toBe(1);
    expect(ws.candidateStats.rejected).toBe(1);

    // 7. Handoff chỉ trả về duy nhất từ khóa đã duyệt
    const handoffRes = await request(app.getHttpServer())
      .get(`/competitors/runs/${run.id}/approved-keywords`)
      .expect(200);
    const handoff = handoffRes.body as {
      runId: number;
      keywords: { candidateId: number; keyword: string; intent: string }[];
    };
    expect(handoff.runId).toBe(run.id);
    expect(handoff.keywords).toHaveLength(1);
    expect(handoff.keywords[0]?.candidateId).toBe(first.id);
    expect(handoff.keywords[0]?.intent).toBe('commercial');
  });

  it('returns 400 on invalid input and 404 on missing run', async () => {
    await request(app.getHttpServer())
      .post('/competitors/runs/direct')
      .send({ mode: 'keyword', query: '' })
      .expect(400);

    await request(app.getHttpServer())
      .get('/competitors/runs/999999')
      .expect(404);
  });
});

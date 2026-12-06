import { Collection } from 'mongodb';
import { ensureIndexes } from '../../core/db/indexes';
import { testMongo } from '../../core/db/testing';
import { CompetitorRepo } from './competitor.repo';
import { COMPETITOR, COMPETITOR_INDEXES } from './db/collections';

function failInsertOnCall(collectionName: string, failingCall: number): void {
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const original = Collection.prototype.insertOne;
  let calls = 0;
  jest
    .spyOn(Collection.prototype, 'insertOne')
    .mockImplementation(async function (this: Collection, doc, options) {
      if (this.collectionName === collectionName) {
        calls++;
        if (calls === failingCall) throw new Error('Injected insert failure');
      }
      return original.call(this, doc, options);
    });
}

function failDeleteOnCall(collectionName: string, failingCall: number): void {
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const original = Collection.prototype.deleteMany;
  let calls = 0;
  jest
    .spyOn(Collection.prototype, 'deleteMany')
    .mockImplementation(async function (this: Collection, filter, options) {
      if (this.collectionName === collectionName) {
        calls++;
        if (calls === failingCall) throw new Error('Injected delete failure');
      }
      return original.call(this, filter, options);
    });
}

describe('CompetitorRepo', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;
  let repo: CompetitorRepo;

  beforeEach(async () => {
    mongo = await testMongo();
    await ensureIndexes(mongo.db, COMPETITOR_INDEXES);
    repo = new CompetitorRepo(mongo.db, mongo.client);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await mongo.close();
  });

  const createRun = () =>
    repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng PE',
      secondaryKeywords: ['màng PE quấn tay'],
      status: 'awaiting_selection',
      selectedUrls: [],
      startedBy: 'dev',
    });

  it('creates, lists and reads a run', async () => {
    const created = await createRun();

    expect(created).toMatchObject({
      clusterId: 12,
      clusterName: 'Màng PE',
      status: 'awaiting_selection',
      startedBy: 'dev',
    });
    expect((await repo.run(created.id))?.id).toBe(created.id);
    expect((await repo.runs()).map((run) => run.id)).toContain(created.id);
  });

  it('updates status and error atomically', async () => {
    const created = await createRun();

    const updated = await repo.setStatus(
      created.id,
      'failed',
      'Crawler timeout',
    );
    expect(updated).toMatchObject({
      status: 'failed',
      error: 'Crawler timeout',
    });
  });

  it('stores SERP URLs for selection validation', async () => {
    const created = await createRun();
    await repo.replaceSerpPages(created.id, [
      {
        url: 'https://one.example/page',
        domain: 'one.example',
        title: 'One',
        snippet: 'One',
        position: 1,
      },
      {
        url: 'https://two.example/page',
        domain: 'two.example',
        title: 'Two',
        snippet: 'Two',
        position: 2,
      },
    ]);

    expect(await repo.serpUrls(created.id)).toEqual([
      'https://one.example/page',
      'https://two.example/page',
    ]);
  });

  it('detects editable insight data before rerun', async () => {
    const created = await createRun();
    await repo.saveInsight({
      runId: created.id,
      ai: { summary: 'AI gốc' },
      aiReason: null,
      promptVersion: 'abcdef123456',
      model: 'test-model',
    });
    await mongo.db.collection(COMPETITOR.insights).updateOne(
      { runId: created.id },
      {
        $set: {
          edited: { summary: 'Bản người sửa' },
          editedBy: 'marketing@example.com',
          editedAt: '2026-12-04T00:00:00.000Z',
        },
      },
    );

    expect(await repo.lostEditableData(created.id)).toBe(1);
  });

  it('replaceDomainKeywords rolls back on failure', async () => {
    const created = await createRun();
    const row = {
      keyword: 'màng pe',
      rankGroup: 1,
      rankAbsolute: 1,
      searchVolume: 100,
      url: 'https://example.com/pe',
      title: 'Màng PE',
      provider: 'dataforseo' as const,
      locationName: 'Vietnam',
      languageName: 'Vietnamese',
      fetchedAt: '2026-12-04T00:00:00.000Z',
    };
    failInsertOnCall(COMPETITOR.domainKeywords, 2);

    await expect(
      repo.replaceDomainKeywords(created.id, [
        row,
        { ...row, keyword: 'màng pe quấn tay' },
      ]),
    ).rejects.toThrow('Injected insert failure');

    expect(
      await mongo.db.collection(COMPETITOR.domainKeywords).countDocuments(),
    ).toBe(0);
  });

  it('replaceSerpPages rolls back on failure', async () => {
    const created = await createRun();
    const page = {
      url: 'https://one.example/page',
      domain: 'one.example',
      title: 'One',
      snippet: 'One',
      position: 1,
    };
    failInsertOnCall(COMPETITOR.pages, 2);

    await expect(
      repo.replaceSerpPages(created.id, [
        page,
        { ...page, url: 'https://two.example/page', position: 2 },
      ]),
    ).rejects.toThrow('Injected insert failure');

    expect(await mongo.db.collection(COMPETITOR.pages).countDocuments()).toBe(
      0,
    );
  });

  it('saveCrawl rolls back on failure', async () => {
    const created = await createRun();
    const url = 'https://one.example/page';
    await repo.replaceSerpPages(created.id, [
      {
        url,
        domain: 'one.example',
        title: 'Original',
        snippet: 'One',
        position: 1,
      },
    ]);
    await repo.saveCrawl(created.id, url, {
      title: 'Original',
      metaDescription: null,
      h1: 'Original',
      pageType: 'blog',
      httpStatus: 200,
      wordCount: 100,
      crawlError: null,
      fetchedAt: '2026-12-04T00:00:00.000Z',
      sections: [{ tag: 'h2', text: 'Original section', position: 0 }],
    });
    failInsertOnCall(COMPETITOR.pageSections, 2);

    await expect(
      repo.saveCrawl(created.id, url, {
        title: 'Changed',
        metaDescription: null,
        h1: 'Changed',
        pageType: 'blog',
        httpStatus: 200,
        wordCount: 120,
        crawlError: null,
        fetchedAt: '2026-12-05T00:00:00.000Z',
        sections: [
          { tag: 'h2', text: 'New section 1', position: 0 },
          { tag: 'h2', text: 'New section 2', position: 1 },
        ],
      }),
    ).rejects.toThrow('Injected insert failure');

    expect((await repo.page(created.id, url))?.title).toBe('Original');
    expect(
      await mongo.db.collection(COMPETITOR.pageSections).find().toArray(),
    ).toMatchObject([{ text: 'Original section' }]);
  });

  it('prepareRerun rolls back on failure', async () => {
    const created = await repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng PE',
      secondaryKeywords: [],
      status: 'done',
      selectedUrls: [],
      startedBy: 'dev',
    });
    const url = 'https://one.example/page';
    await repo.replaceSerpPages(created.id, [
      {
        url,
        domain: 'one.example',
        title: 'One',
        snippet: 'One',
        position: 1,
      },
    ]);
    await repo.saveCrawl(created.id, url, {
      title: 'One',
      metaDescription: null,
      h1: 'One',
      pageType: 'blog',
      httpStatus: 200,
      wordCount: 100,
      crawlError: null,
      fetchedAt: '2026-12-04T00:00:00.000Z',
      sections: [{ tag: 'h2', text: 'Section', position: 0 }],
    });
    const page = (await repo.pages(created.id))[0];
    await repo.upsertClassification({
      runId: created.id,
      pageId: page.id,
      kind: {
        ai: 'news_blog',
        edited: null,
        editedBy: null,
        editedAt: null,
      },
      intent: {
        ai: 'commercial',
        edited: null,
        editedBy: null,
        editedAt: null,
      },
      confidence: 0.9,
      method: 'rule',
      signals: ['test'],
      ambiguous: false,
    });
    await repo.upsertCandidate({
      runId: created.id,
      normalizedKey: 'mang pe',
      keyword: {
        ai: 'màng pe',
        edited: null,
        editedBy: null,
        editedAt: null,
      },
      variants: ['màng pe'],
      evidence: [],
      metrics: [],
      intentHint: 'commercial',
      intent: {
        ai: 'commercial',
        edited: null,
        editedBy: null,
        editedAt: null,
      },
      contentType: {
        ai: 'blog',
        edited: null,
        editedBy: null,
        editedAt: null,
      },
      decision: {
        ai: 'pending',
        edited: null,
        editedBy: null,
        editedAt: null,
      },
    });
    const candidate = (await repo.candidates(created.id))[0];
    const round = await repo.createReviewRound({
      runId: created.id,
      providers: [{ name: 'claude', model: 'lite' }],
      candidateCount: 1,
      plannedCalls: 1,
      startedBy: 'dev',
    });
    await repo.upsertCandidateReview({
      candidateId: candidate.id,
      roundId: round.id,
      provider: 'claude',
      model: 'lite',
      verdict: 'fit',
      productFit: 'high',
      businessFit: 'high',
      intent: 'commercial',
      contentType: 'blog',
      reason: 'Khớp sản phẩm',
      evidenceIds: [],
    });
    failDeleteOnCall(COMPETITOR.candidateReviews, 1);

    await expect(repo.prepareRerun(created.id)).rejects.toThrow(
      'Injected delete failure',
    );

    expect(
      await mongo.db.collection(COMPETITOR.pageSections).countDocuments(),
    ).toBe(1);
    expect(
      await mongo.db
        .collection(COMPETITOR.pageClassifications)
        .countDocuments(),
    ).toBe(1);
    expect(
      await mongo.db.collection(COMPETITOR.keywordCandidates).countDocuments(),
    ).toBe(1);
    expect(
      await mongo.db.collection(COMPETITOR.candidateReviews).countDocuments(),
    ).toBe(1);
    expect((await repo.run(created.id))?.status).toBe('done');
  });
});

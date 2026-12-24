import { testMongo } from '../../core/db/testing';
import type { CompetitorJob } from './competitor.processor';
import { CompetitorRepo } from './competitor.repo';
import { watchCompetitors } from './competitor.watch';
import { COMPETITOR } from './db/collections';

const LONG_AGO = '2026-12-10T08:13:51.922Z';

describe('lost competitor runs', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;
  beforeEach(async () => {
    mongo = await testMongo();
  });
  afterEach(() => mongo.close());

  async function world(jobs: CompetitorJob[]) {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await repo.createRun({
      clusterId: 1,
      clusterName: 'Túi chống sốc',
      intent: 'commercial',
      focusKeyword: 'túi chống sốc',
      secondaryKeywords: [],
      status: 'analyzing',
      selectedUrls: [],
      startedBy: 'dev',
    });
    const round = await repo.createReviewRound({
      runId: run.id,
      providers: [],
      candidateCount: 1,
      plannedCalls: 1,
      startedBy: 'dev',
    });
    const old = { $set: { createdAt: LONG_AGO, updatedAt: LONG_AGO } };
    await mongo.db.collection(COMPETITOR.runs).updateMany({}, old);
    await mongo.db.collection(COMPETITOR.reviewRounds).updateMany({}, old);
    const queue = {
      getJobs: () => Promise.resolve(jobs.map((data) => ({ data }))),
    };
    const watch = watchCompetitors(queue as never, repo);
    const states = async () => [
      (await repo.run(run.id))?.status,
      (await repo.reviewRound(round.id))?.status,
    ];
    return { repo, run, round, watch, states };
  }

  it('closes a run and a review round that no job works on', async () => {
    const w = await world([]);
    await w.watch.check();
    expect(await w.states()).toEqual(['failed', 'failed']);
  });

  it('tells the job of a run from the job of its review round', async () => {
    const w = await world([{ runId: 1, step: 'review', roundId: 1 }]);
    await w.watch.check();
    expect(await w.states()).toEqual(['failed', 'queued']);
  });

  it('leaves both alone while they show signs of life', async () => {
    const w = await world([]);
    await w.repo.beat(w.run.id);
    await w.repo.beat(w.run.id, w.round.id);
    await w.watch.check();
    expect(await w.states()).toEqual(['analyzing', 'queued']);
  });
});

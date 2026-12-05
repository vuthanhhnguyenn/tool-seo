import { memoryDb } from '../keyword-research/testing';
import { CompetitorRepo } from './competitor.repo';
import { competitorInsights } from './db/schema';
import { eq } from 'drizzle-orm';

describe('CompetitorRepo', () => {
  it('creates, lists and reads a run', () => {
    const repo = new CompetitorRepo(memoryDb());
    const created = repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng PE',
      secondaryKeywords: ['màng PE quấn tay'],
      status: 'awaiting_selection',
      selectedUrls: [],
      startedBy: 'marketing@example.com',
    });

    expect(created).toMatchObject({
      clusterId: 12,
      clusterName: 'Màng PE',
      status: 'awaiting_selection',
      startedBy: 'marketing@example.com',
    });
    expect(repo.run(created.id)?.id).toBe(created.id);
    expect(repo.runs().map((run) => run.id)).toContain(created.id);
  });

  it('updates status and error atomically', () => {
    const repo = new CompetitorRepo(memoryDb());
    const created = repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'informational',
      focusKeyword: 'màng PE là gì',
      secondaryKeywords: [],
      status: 'queued',
      selectedUrls: ['https://competitor.example/page'],
      startedBy: 'dev',
    });

    const updated = repo.setStatus(created.id, 'failed', 'Crawler timeout');
    expect(updated).toMatchObject({
      status: 'failed',
      error: 'Crawler timeout',
    });
  });

  it('stores SERP URLs for selection validation', () => {
    const repo = new CompetitorRepo(memoryDb());
    const created = repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng PE',
      secondaryKeywords: [],
      status: 'awaiting_selection',
      selectedUrls: [],
      startedBy: 'dev',
    });
    repo.replaceSerpPages(created.id, [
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

    expect(repo.serpUrls(created.id)).toEqual([
      'https://one.example/page',
      'https://two.example/page',
    ]);
  });

  it('detects editable insight data before rerun', () => {
    const db = memoryDb();
    const repo = new CompetitorRepo(db);
    const created = repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng PE',
      secondaryKeywords: [],
      status: 'done',
      selectedUrls: [],
      startedBy: 'dev',
    });
    repo.saveInsight({
      runId: created.id,
      ai: { summary: 'AI gốc' },
      aiReason: null,
      promptVersion: 'abcdef123456',
      model: 'test-model',
    });
    db.update(competitorInsights)
      .set({
        edited: { summary: 'Bản người sửa' } as never,
        editedBy: 'marketing@example.com',
        editedAt: '2026-12-04T00:00:00.000Z',
      })
      .where(eq(competitorInsights.runId, created.id))
      .run();

    expect(repo.lostEditableData(created.id)).toBe(1);
  });
});

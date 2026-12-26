import { NotFoundException } from '@nestjs/common';
import type { Db } from 'mongodb';
import { testMongo } from '../../core/db/testing';
import { SeoPipelineService } from './pipeline.service';

describe('SeoPipelineService', () => {
  let db: Db;
  let mongo: Awaited<ReturnType<typeof testMongo>>;
  beforeAll(async () => {
    mongo = await testMongo();
    db = mongo.db;
  });
  afterAll(() => mongo.close());

  it('creates a pipeline, manages items through stages, and avoids duplicate clusters', async () => {
    const service = new SeoPipelineService(db);
    const created = await service.create(
      { name: 'Chiến dịch hộp carton', researchRunId: 9 },
      'intern@hupuna.local',
    );
    expect(created.id).toMatch(/^pipe_/);
    expect(created.items).toEqual([]);

    const added = await service.addItem(created.id, {
      clusterId: 101,
      focusKeyword: 'hộp carton 3 lớp',
      clusterKeywords: ['mua hộp carton 3 lớp', 'giá hộp carton 3 lớp'],
      targetKind: 'new',
    });
    expect(added.items).toHaveLength(1);
    expect(added.items[0].stage).toBe('picked');

    // Adding the same cluster twice is idempotent
    const deduped = await service.addItem(created.id, {
      clusterId: 101,
      focusKeyword: 'hộp carton 3 lớp',
      clusterKeywords: [],
      targetKind: 'new',
    });
    expect(deduped.items).toHaveLength(1);

    const progressed = await service.updateItem(created.id, 101, {
      competitorRunId: 55,
      selectedOptionId: 'opt-1',
      articleId: 77,
      stage: 'writing',
    });
    expect(progressed.items[0].competitorRunId).toBe(55);
    expect(progressed.items[0].articleId).toBe(77);
    expect(progressed.items[0].stage).toBe('writing');

    const removed = await service.removeItem(created.id, 101);
    expect(removed.items).toEqual([]);
  });

  it('throws NotFoundException for missing pipeline or missing cluster', async () => {
    const service = new SeoPipelineService(db);
    await expect(service.get('pipe_missing')).rejects.toThrow(
      NotFoundException,
    );
    const created = await service.create(
      { name: 'Test', researchRunId: 1 },
      'u@hupuna.local',
    );
    await expect(
      service.updateItem(created.id, 999, { stage: 'done' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('keeps every change when requests run at the same time', async () => {
    const service = new SeoPipelineService(db);
    const { id } = await service.create(
      { name: 'Song song', researchRunId: 1 },
      'u@hupuna.local',
    );
    const add = (clusterId: number) =>
      service.addItem(id, {
        clusterId,
        focusKeyword: `từ ${clusterId}`,
        clusterKeywords: [],
        targetKind: 'new',
      });
    await Promise.all([1, 2, 3, 4, 5, 5].map(add));
    expect(
      (await service.get(id)).items.map((i) => i.clusterId).sort(),
    ).toEqual([1, 2, 3, 4, 5]);

    await Promise.all([
      service.updateItem(id, 1, { articleId: 77 }),
      service.updateItem(id, 1, { clusterKeywords: ['a'] }),
      service.updateItem(id, 2, { stage: 'writing' }),
      service.removeItem(id, 3),
    ]);
    const { items } = await service.get(id);
    expect(items.map((i) => i.clusterId).sort()).toEqual([1, 2, 4, 5]);
    expect(items.find((i) => i.clusterId === 1)).toMatchObject({
      articleId: 77,
      clusterKeywords: ['a'],
    });
    expect(items.find((i) => i.clusterId === 2)?.stage).toBe('writing');
  });

  it('starts from one researched keyword without a research run', async () => {
    const service = new SeoPipelineService(db);
    const created = await service.create(
      {
        name: 'FEFCO',
        focusKeyword: 'tiêu chuẩn fefco',
        keywords: ['mã fefco'],
        competitorRunId: null,
        auto: {
          until: 'outline',
          pageType: 'blog',
          frame: 'auto',
          facts: 'Giao 2 ngày',
        },
      },
      'intern@hupuna.local',
    );
    expect(created.researchRunId).toBeNull();
    expect(created.auto).toEqual({
      until: 'outline',
      pageType: 'blog',
      frame: 'auto',
      facts: 'Giao 2 ngày',
    });
    expect(created.items).toMatchObject([
      {
        clusterId: 1,
        focusKeyword: 'tiêu chuẩn fefco',
        clusterKeywords: ['mã fefco'],
        stage: 'picked',
      },
    ]);
    const moved = await service.updateItem(created.id, 1, {
      competitorRunId: 4,
    });
    expect(moved.items[0].competitorRunId).toBe(4);

    const reused = await service.create(
      {
        name: 'FEFCO',
        focusKeyword: 'tiêu chuẩn fefco',
        keywords: [],
        competitorRunId: 9,
        auto: { until: 'draft', pageType: 'blog', frame: 'auto', facts: '' },
      },
      'intern@hupuna.local',
    );
    expect(reused.items[0]).toMatchObject({
      competitorRunId: 9,
      stage: 'competitor_ready',
    });
  });
});

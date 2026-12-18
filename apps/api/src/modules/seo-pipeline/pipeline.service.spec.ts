import { NotFoundException } from '@nestjs/common';
import type { Db } from 'mongodb';
import { SeoPipelineService } from './pipeline.service';

function fakeDb() {
  const rows = new Map<string, Record<string, unknown>>();
  const collection = {
    createIndex: jest.fn().mockResolvedValue('updatedAt_-1'),
    find: () => ({
      sort: () => ({
        limit: (n: number) => ({
          toArray: async () =>
            [...rows.values()]
              .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
              .slice(0, n),
        }),
      }),
    }),
    findOne: async (query: { _id: string }) => rows.get(query._id) ?? null,
    insertOne: async (doc: { _id: string }) => {
      rows.set(doc._id, structuredClone(doc));
      return { insertedId: doc._id };
    },
    updateOne: async (query: { _id: string }, update: { $set: Record<string, unknown> }) => {
      const existing = rows.get(query._id);
      if (!existing) return { matchedCount: 0 };
      rows.set(query._id, { ...existing, ...structuredClone(update.$set) });
      return { matchedCount: 1 };
    },
    deleteOne: async (query: { _id: string }) => ({
      deletedCount: rows.delete(query._id) ? 1 : 0,
    }),
  };
  return { collection: () => collection } as unknown as Db;
}

describe('SeoPipelineService', () => {
  it('creates a pipeline, manages items through stages, and avoids duplicate clusters', async () => {
    const service = new SeoPipelineService(fakeDb());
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
    const service = new SeoPipelineService(fakeDb());
    await expect(service.get('pipe_missing')).rejects.toThrow(NotFoundException);
    const created = await service.create({ name: 'Test', researchRunId: 1 }, 'u@hupuna.local');
    await expect(service.updateItem(created.id, 999, { stage: 'done' })).rejects.toThrow(
      NotFoundException,
    );
  });
});

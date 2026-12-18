import { Inject, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import {
  SeoPipelineSchema,
  type AddPipelineItem,
  type CreatePipeline,
  type PipelineItem,
  type SeoPipeline,
  type UpdatePipelineItem,
} from '@seo/shared';
import { randomUUID } from 'node:crypto';
import type { Collection, Db } from 'mongodb';
import { MONGO } from '../../core/db/mongo.module';

type PipelineDoc = { _id: string } & Omit<SeoPipeline, 'id'>;

function toDto(doc: PipelineDoc): SeoPipeline {
  const { _id, ...rest } = doc;
  return SeoPipelineSchema.parse({ id: _id, ...rest });
}

@Injectable()
export class SeoPipelineService implements OnModuleInit {
  private readonly collection: Collection<PipelineDoc>;

  constructor(@Inject(MONGO) db: Db) {
    this.collection = db.collection<PipelineDoc>('seo_pipelines');
  }

  async onModuleInit(): Promise<void> {
    await this.collection.createIndex({ updatedAt: -1 }).catch(() => undefined);
  }

  async list(limit = 50): Promise<SeoPipeline[]> {
    const safeLimit = Math.max(1, Math.min(limit, 100));
    const docs = await this.collection
      .find({})
      .sort({ updatedAt: -1 })
      .limit(safeLimit)
      .toArray();
    return docs.map(toDto);
  }

  async get(id: string): Promise<SeoPipeline> {
    const doc = await this.collection.findOne({ _id: id });
    if (!doc) throw new NotFoundException(`Không tìm thấy quy trình ${id}`);
    return toDto(doc);
  }

  async create(body: CreatePipeline, user: string): Promise<SeoPipeline> {
    const now = new Date().toISOString();
    const doc: PipelineDoc = {
      _id: `pipe_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      name: body.name,
      researchRunId: body.researchRunId,
      items: [],
      createdBy: user || 'dev@hupuna.local',
      createdAt: now,
      updatedAt: now,
    };
    await this.collection.insertOne(doc);
    return toDto(doc);
  }

  async remove(id: string): Promise<{ deleted: true }> {
    const res = await this.collection.deleteOne({ _id: id });
    if (res.deletedCount === 0) {
      throw new NotFoundException(`Không tìm thấy quy trình ${id}`);
    }
    return { deleted: true };
  }

  async addItem(id: string, body: AddPipelineItem): Promise<SeoPipeline> {
    const current = await this.get(id);
    if (current.items.some((item) => item.clusterId === body.clusterId)) {
      return current;
    }
    const now = new Date().toISOString();
    const nextItem: PipelineItem = {
      clusterId: body.clusterId,
      focusKeyword: body.focusKeyword,
      clusterKeywords: body.clusterKeywords,
      targetKind: body.targetKind,
      sourceUrl: body.sourceUrl ?? null,
      competitorRunId: null,
      competitorJobId: null,
      selectedOptionId: null,
      articleId: null,
      stage: 'picked',
      updatedAt: now,
    };
    const items = [...current.items, nextItem];
    await this.collection.updateOne(
      { _id: id },
      { $set: { items, updatedAt: now } },
    );
    return { ...current, items, updatedAt: now };
  }

  async removeItem(id: string, clusterId: number): Promise<SeoPipeline> {
    const current = await this.get(id);
    const items = current.items.filter((item) => item.clusterId !== clusterId);
    const now = new Date().toISOString();
    await this.collection.updateOne(
      { _id: id },
      { $set: { items, updatedAt: now } },
    );
    return { ...current, items, updatedAt: now };
  }

  async updateItem(
    id: string,
    clusterId: number,
    body: UpdatePipelineItem,
  ): Promise<SeoPipeline> {
    const current = await this.get(id);
    const index = current.items.findIndex((item) => item.clusterId === clusterId);
    if (index < 0) {
      throw new NotFoundException(`Cụm #${clusterId} chưa nằm trong quy trình ${id}`);
    }
    const now = new Date().toISOString();
    const existing = current.items[index];
    const updated: PipelineItem = {
      ...existing,
      ...(body.clusterKeywords !== undefined ? { clusterKeywords: body.clusterKeywords } : {}),
      ...(body.competitorRunId !== undefined ? { competitorRunId: body.competitorRunId } : {}),
      ...(body.competitorJobId !== undefined ? { competitorJobId: body.competitorJobId } : {}),
      ...(body.selectedOptionId !== undefined ? { selectedOptionId: body.selectedOptionId } : {}),
      ...(body.articleId !== undefined ? { articleId: body.articleId } : {}),
      ...(body.stage !== undefined ? { stage: body.stage } : {}),
      updatedAt: now,
    };
    const items = current.items.map((item, i) => (i === index ? updated : item));
    await this.collection.updateOne(
      { _id: id },
      { $set: { items, updatedAt: now } },
    );
    return { ...current, items, updatedAt: now };
  }
}

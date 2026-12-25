import {
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  DIRECT_CLUSTER_ID,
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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

  async listPage(
    limit: number,
    offset: number,
    query?: string,
  ): Promise<{ items: SeoPipeline[]; total: number; limit: number; offset: number }> {
    const trimmed = query?.trim();
    const filter = trimmed
      ? { name: { $regex: escapeRegex(trimmed), $options: 'i' } }
      : {};
    const [docs, total] = await Promise.all([
      this.collection
        .find(filter)
        .sort({ updatedAt: -1 })
        .skip(offset)
        .limit(limit)
        .toArray(),
      this.collection.countDocuments(filter),
    ]);
    return {
      items: docs.map(toDto),
      total,
      limit,
      offset,
    };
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
      ...('researchRunId' in body
        ? { researchRunId: body.researchRunId, auto: null, items: [] }
        : {
            researchRunId: null,
            auto: body.auto,
            items: [
              {
                clusterId: DIRECT_CLUSTER_ID,
                focusKeyword: body.focusKeyword,
                clusterKeywords: body.keywords,
                targetKind: 'new' as const,
                sourceUrl: null,
                competitorRunId: body.competitorRunId,
                competitorJobId: null,
                selectedOptionId: null,
                articleId: null,
                stage: body.competitorRunId
                  ? ('competitor_ready' as const)
                  : ('picked' as const),
                updatedAt: now,
              },
            ],
          }),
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

  // Items are changed in place: two requests at once must not overwrite each other's items.
  async addItem(id: string, body: AddPipelineItem): Promise<SeoPipeline> {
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
    await this.collection.updateOne(
      { _id: id, 'items.clusterId': { $ne: body.clusterId } },
      { $push: { items: nextItem }, $set: { updatedAt: now } },
    );
    return this.get(id);
  }

  async removeItem(id: string, clusterId: number): Promise<SeoPipeline> {
    await this.collection.updateOne(
      { _id: id },
      {
        $pull: { items: { clusterId } },
        $set: { updatedAt: new Date().toISOString() },
      },
    );
    return this.get(id);
  }

  async updateItem(
    id: string,
    clusterId: number,
    body: UpdatePipelineItem,
  ): Promise<SeoPipeline> {
    const now = new Date().toISOString();
    const changed: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(body)) {
      if (value !== undefined) changed[`items.$.${field}`] = value;
    }
    const result = await this.collection.updateOne(
      { _id: id, 'items.clusterId': clusterId },
      {
        $set: {
          ...changed,
          'items.$.updatedAt': now,
          updatedAt: now,
        },
      },
    );
    const current = await this.get(id);
    if (result.matchedCount === 0) {
      throw new NotFoundException(
        `Cụm #${clusterId} chưa nằm trong quy trình ${id}`,
      );
    }
    return current;
  }
}

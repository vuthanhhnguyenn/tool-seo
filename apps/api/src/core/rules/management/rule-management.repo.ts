import { Inject, Injectable } from '@nestjs/common';
import type {
  ManagedRuleLevel,
  RuleAuditAction,
  RuleAuditTarget,
} from '@seo/shared';
import type { Db } from 'mongodb';
import { nextId } from '../../db/counters';
import { MONGO } from '../../db/mongo.module';
import {
  RULE_MGMT,
  type PhraseOverrideDoc,
  type RuleAuditLogDoc,
  type RuleExecutionLogDoc,
  type RuleOverrideDoc,
} from './collections';

@Injectable()
export class RuleManagementRepo {
  constructor(@Inject(MONGO) private readonly db: Db) {}

  private overridesCol() {
    return this.db.collection<RuleOverrideDoc>(RULE_MGMT.overrides);
  }

  private phrasesCol() {
    return this.db.collection<PhraseOverrideDoc>(RULE_MGMT.phraseOverrides);
  }

  private auditCol() {
    return this.db.collection<RuleAuditLogDoc>(RULE_MGMT.auditLogs);
  }

  private execCol() {
    return this.db.collection<RuleExecutionLogDoc>(RULE_MGMT.executionLogs);
  }

  async listOverrides(): Promise<RuleOverrideDoc[]> {
    return this.overridesCol().find({}).toArray();
  }

  async getOverride(key: string): Promise<RuleOverrideDoc | null> {
    return this.overridesCol().findOne({ _id: key });
  }

  async upsertOverride(doc: RuleOverrideDoc): Promise<RuleOverrideDoc> {
    await this.overridesCol().replaceOne({ _id: doc._id }, doc, {
      upsert: true,
    });
    return doc;
  }

  async deleteOverride(key: string): Promise<void> {
    await this.overridesCol().deleteOne({ _id: key });
  }

  async listPhraseOverrides(): Promise<PhraseOverrideDoc[]> {
    return this.phrasesCol().find({}).toArray();
  }

  async getPhraseOverride(key: string): Promise<PhraseOverrideDoc | null> {
    return this.phrasesCol().findOne({ _id: key });
  }

  async upsertPhraseOverride(
    doc: PhraseOverrideDoc,
  ): Promise<PhraseOverrideDoc> {
    await this.phrasesCol().replaceOne({ _id: doc._id }, doc, {
      upsert: true,
    });
    return doc;
  }

  async deletePhraseOverride(key: string): Promise<void> {
    await this.phrasesCol().deleteOne({ _id: key });
  }

  async insertAuditLog(input: {
    targetType: RuleAuditTarget;
    targetKey: string;
    action: RuleAuditAction;
    actor: string;
    reason: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  }): Promise<RuleAuditLogDoc> {
    const _id = await nextId(this.db, RULE_MGMT.auditLogs);
    const doc: RuleAuditLogDoc = {
      _id,
      ...input,
      createdAt: new Date().toISOString(),
    };
    await this.auditCol().insertOne(doc);
    return doc;
  }

  async getAuditLog(id: number): Promise<RuleAuditLogDoc | null> {
    return this.auditCol().findOne({ _id: id });
  }

  async listAuditLogs(query: {
    targetType?: RuleAuditTarget;
    targetKey?: string;
    limit: number;
    offset: number;
  }): Promise<{ items: RuleAuditLogDoc[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (query.targetType) filter.targetType = query.targetType;
    if (query.targetKey) filter.targetKey = query.targetKey;
    const [items, total] = await Promise.all([
      this.auditCol()
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(query.offset)
        .limit(query.limit)
        .toArray(),
      this.auditCol().countDocuments(filter),
    ]);
    return { items, total };
  }

  async insertExecutionLog(input: {
    ruleIds: string[];
    findings: { ruleId: string; level: ManagedRuleLevel; message: string }[];
    passed: boolean;
  }): Promise<void> {
    const _id = await nextId(this.db, RULE_MGMT.executionLogs);
    await this.execCol().insertOne({
      _id,
      ...input,
      createdAt: new Date().toISOString(),
    });
  }

  async listExecutionLogsSince(
    sinceIso: string,
  ): Promise<RuleExecutionLogDoc[]> {
    return this.execCol()
      .find({ createdAt: { $gte: sinceIso } })
      .sort({ createdAt: -1 })
      .limit(5000)
      .toArray();
  }
}

import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  ManagedRuleListSchema,
  ManagedRuleSchema,
  PhraseGroupDtoSchema,
  RuleAuditLogListSchema,
  RuleAuditLogSchema,
  RuleHealthSummarySchema,
  type ManagedRule,
  type ManagedRuleLevel,
  type ManagedRuleList,
  type PhraseGroupDto,
  type RuleAuditLog,
  type RuleAuditLogList,
  type RuleAuditTarget,
  type RuleHealthSummary,
  type RuleModule,
  type UpdatePhraseGroup,
  type UpdateRuleOverride,
} from '@seo/shared';
import type { Db } from 'mongodb';
import { ensureIndexes } from '../../db/indexes';
import { MONGO } from '../../db/mongo.module';
import { loadDefaultRuleConfig } from '../config/rule-config';
import {
  RULE_MGMT_INDEXES,
  type PhraseOverrideDoc,
  type RuleAuditLogDoc,
  type RuleOverrideDoc,
} from './collections';
import { RuleManagementRepo } from './rule-management.repo';
import {
  PHRASE_GROUP_META,
  getRuleRegistry,
  type RegistryRuleEntry,
} from './rule-registry';
import { setRuleRuntimeHooks, type RuntimeRuleOverride } from './rule-runtime';

function toAuditDto(doc: RuleAuditLogDoc): RuleAuditLog {
  return RuleAuditLogSchema.parse({
    id: doc._id,
    targetType: doc.targetType,
    targetKey: doc.targetKey,
    action: doc.action,
    actor: doc.actor,
    reason: doc.reason,
    before: doc.before,
    after: doc.after,
    createdAt: doc.createdAt,
  });
}

@Injectable()
export class RuleManagementService implements OnModuleInit, OnModuleDestroy {
  private ruleOverrideCache = new Map<string, RuntimeRuleOverride>();
  private phraseOverrideCache: Record<string, string[]> = {};

  constructor(
    @Inject(MONGO) private readonly db: Db,
    private readonly repo: RuleManagementRepo,
  ) {}

  async onModuleInit(): Promise<void> {
    await ensureIndexes(this.db, RULE_MGMT_INDEXES);
    await this.refreshCache();
    setRuleRuntimeHooks({
      getRuleOverride: (ruleId) => this.ruleOverrideCache.get(ruleId),
      getPhraseOverrides: () => this.phraseOverrideCache,
      recordExecution: (record) => {
        void this.repo.insertExecutionLog(record).catch(() => undefined);
      },
    });
  }

  onModuleDestroy(): void {
    setRuleRuntimeHooks(null);
  }

  /** Đồng bộ cache in-memory từ MongoDB để runner/config đọc tức thì không tốn round-trip DB. */
  async refreshCache(): Promise<void> {
    const [overrides, phrases] = await Promise.all([
      this.repo.listOverrides(),
      this.repo.listPhraseOverrides(),
    ]);
    const nextRuleMap = new Map<string, RuntimeRuleOverride>();
    for (const o of overrides) {
      nextRuleMap.set(o.ruleId, { enabled: o.enabled, level: o.level });
      nextRuleMap.set(o._id, { enabled: o.enabled, level: o.level });
    }
    const nextPhraseMap: Record<string, string[]> = {};
    for (const p of phrases) {
      nextPhraseMap[p._id] = p.items;
    }
    this.ruleOverrideCache = nextRuleMap;
    this.phraseOverrideCache = nextPhraseMap;
  }

  private findRegistryEntry(key: string): RegistryRuleEntry {
    const entry = getRuleRegistry().find((r) => r.key === key);
    if (!entry) throw new NotFoundException(`Không tìm thấy rule "${key}"`);
    return entry;
  }

  async listRules(query: {
    module?: RuleModule;
    level?: ManagedRuleLevel;
    q?: string;
    days?: number;
    limit?: number;
    page?: number;
  }): Promise<ManagedRuleList> {
    const days = Math.min(Math.max(query.days ?? 30, 1), 365);
    const sinceIso = new Date(
      Date.now() - days * 24 * 60 * 60 * 1000,
    ).toISOString();

    const [overrides, execLogs] = await Promise.all([
      this.repo.listOverrides(),
      this.repo.listExecutionLogsSince(sinceIso),
    ]);
    const overrideByKey = new Map(overrides.map((o) => [o._id, o]));

    // Aggregate check counts & failures per ruleId
    const statsByRuleId = new Map<
      string,
      { totalChecks: number; failedCount: number; lastCheckedAt: string | null }
    >();
    for (const log of execLogs) {
      for (const rid of log.ruleIds) {
        const s = statsByRuleId.get(rid) ?? {
          totalChecks: 0,
          failedCount: 0,
          lastCheckedAt: null,
        };
        s.totalChecks += 1;
        if (!s.lastCheckedAt || log.createdAt > s.lastCheckedAt) {
          s.lastCheckedAt = log.createdAt;
        }
        statsByRuleId.set(rid, s);
      }
      const failedInLog = new Set(log.findings.map((f) => f.ruleId));
      for (const rid of failedInLog) {
        const s = statsByRuleId.get(rid) ?? {
          totalChecks: 1,
          failedCount: 0,
          lastCheckedAt: log.createdAt,
        };
        s.failedCount += 1;
        statsByRuleId.set(rid, s);
      }
    }

    const search = (query.q ?? '').trim().toLowerCase();
    const filtered: ManagedRule[] = getRuleRegistry()
      .map((entry) => {
        const ov = overrideByKey.get(entry.key);
        const s = statsByRuleId.get(entry.id) ?? {
          totalChecks: 0,
          failedCount: 0,
          lastCheckedAt: null,
        };
        const passRate =
          s.totalChecks > 0
            ? Number(
                (
                  ((s.totalChecks - s.failedCount) / s.totalChecks) *
                  100
                ).toFixed(1),
              )
            : null;
        return ManagedRuleSchema.parse({
          key: entry.key,
          id: entry.id,
          module: entry.module,
          step: entry.step,
          title: entry.title,
          description: entry.description,
          defaultLevel: entry.defaultLevel,
          level: ov?.level ?? entry.defaultLevel,
          enforce: entry.enforce,
          enabled: ov?.enabled ?? true,
          note: ov?.note ?? null,
          hasOverride: Boolean(ov),
          updatedBy: ov?.updatedBy ?? null,
          updatedAt: ov?.updatedAt ?? null,
          stats: {
            totalChecks: s.totalChecks,
            failedCount: s.failedCount,
            passRate,
            lastCheckedAt: s.lastCheckedAt,
          },
        });
      })
      .filter((item) => {
        if (query.module && item.module !== query.module) return false;
        if (query.level && item.level !== query.level) return false;
        if (search) {
          const hay =
            `${item.id} ${item.title} ${item.description} ${item.step}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

    const total = filtered.length;
    const overrideCount = filtered.filter((r) => r.hasOverride).length;
    const disabledCount = filtered.filter((r) => !r.enabled).length;

    if (query.limit !== undefined) {
      const page = Math.max(query.page ?? 1, 1);
      const start = (page - 1) * query.limit;
      const items = filtered.slice(start, start + query.limit);
      return ManagedRuleListSchema.parse({
        items,
        total,
        days,
        page,
        limit: query.limit,
        overrideCount,
        disabledCount,
      });
    }

    return ManagedRuleListSchema.parse({
      items: filtered,
      total,
      days,
      overrideCount,
      disabledCount,
    });
  }

  async updateRule(
    key: string,
    input: UpdateRuleOverride,
    actor: string,
  ): Promise<ManagedRule> {
    const entry = this.findRegistryEntry(key);
    const existing = await this.repo.getOverride(key);
    const before = {
      enabled: existing?.enabled ?? true,
      level: existing?.level ?? entry.defaultLevel,
      note: existing?.note ?? null,
    };
    const nextDoc: RuleOverrideDoc = {
      _id: key,
      ruleId: entry.id,
      enabled: input.enabled ?? before.enabled,
      level: input.level ?? before.level,
      note: input.note !== undefined ? input.note : before.note,
      updatedBy: actor,
      updatedAt: new Date().toISOString(),
    };

    await this.repo.upsertOverride(nextDoc);
    await this.repo.insertAuditLog({
      targetType: 'rule',
      targetKey: key,
      action: 'update',
      actor,
      reason: input.reason,
      before,
      after: {
        enabled: nextDoc.enabled,
        level: nextDoc.level,
        note: nextDoc.note,
      },
    });
    await this.refreshCache();

    const list = await this.listRules({ q: entry.id });
    return list.items.find((i) => i.key === key)!;
  }

  async resetRule(
    key: string,
    reason: string,
    actor: string,
  ): Promise<ManagedRule> {
    const entry = this.findRegistryEntry(key);
    const existing = await this.repo.getOverride(key);
    if (!existing)
      throw new BadRequestException(
        `Rule "${key}" đang dùng cấu hình mặc định`,
      );

    await this.repo.deleteOverride(key);
    await this.repo.insertAuditLog({
      targetType: 'rule',
      targetKey: key,
      action: 'reset',
      actor,
      reason,
      before: {
        enabled: existing.enabled,
        level: existing.level,
        note: existing.note,
      },
      after: {
        enabled: true,
        level: entry.defaultLevel,
        note: null,
      },
    });
    await this.refreshCache();

    const list = await this.listRules({ q: entry.id });
    return list.items.find((i) => i.key === key)!;
  }

  async listPhraseGroups(): Promise<PhraseGroupDto[]> {
    const defaults = loadDefaultRuleConfig() as unknown as Record<
      string,
      string[]
    >;
    const overrides = await this.repo.listPhraseOverrides();
    const overrideByKey = new Map(overrides.map((o) => [o._id, o]));

    return PHRASE_GROUP_META.map((meta) => {
      const defItems = Array.isArray(defaults[meta.key])
        ? defaults[meta.key]
        : [];
      const ov = overrideByKey.get(meta.key);
      return PhraseGroupDtoSchema.parse({
        key: meta.key,
        label: meta.label,
        description: meta.description,
        defaultItems: defItems,
        items: ov ? ov.items : defItems,
        hasOverride: Boolean(ov),
        updatedBy: ov?.updatedBy ?? null,
        updatedAt: ov?.updatedAt ?? null,
      });
    });
  }

  async updatePhraseGroup(
    groupKey: string,
    input: UpdatePhraseGroup,
    actor: string,
  ): Promise<PhraseGroupDto> {
    const meta = PHRASE_GROUP_META.find((m) => m.key === groupKey);
    if (!meta)
      throw new NotFoundException(`Không tìm thấy nhóm từ điển "${groupKey}"`);

    const defaults = loadDefaultRuleConfig() as unknown as Record<
      string,
      string[]
    >;
    const existing = await this.repo.getPhraseOverride(groupKey);
    const beforeItems = existing?.items ?? defaults[groupKey] ?? [];
    const normalized = Array.from(
      new Set(
        input.items.map((x) => x.normalize('NFC').trim()).filter(Boolean),
      ),
    );

    const doc: PhraseOverrideDoc = {
      _id: groupKey,
      items: normalized,
      updatedBy: actor,
      updatedAt: new Date().toISOString(),
    };
    await this.repo.upsertPhraseOverride(doc);
    await this.repo.insertAuditLog({
      targetType: 'phrase_group',
      targetKey: groupKey,
      action: 'update',
      actor,
      reason: input.reason,
      before: { count: beforeItems.length, items: beforeItems },
      after: { count: normalized.length, items: normalized },
    });
    await this.refreshCache();

    const groups = await this.listPhraseGroups();
    return groups.find((g) => g.key === groupKey)!;
  }

  async resetPhraseGroup(
    groupKey: string,
    reason: string,
    actor: string,
  ): Promise<PhraseGroupDto> {
    const meta = PHRASE_GROUP_META.find((m) => m.key === groupKey);
    if (!meta)
      throw new NotFoundException(`Không tìm thấy nhóm từ điển "${groupKey}"`);

    const existing = await this.repo.getPhraseOverride(groupKey);
    if (!existing)
      throw new BadRequestException(
        `Nhóm từ điển "${groupKey}" đang dùng danh sách mặc định`,
      );

    const defaults = loadDefaultRuleConfig() as unknown as Record<
      string,
      string[]
    >;
    const defaultItems = defaults[groupKey] ?? [];
    await this.repo.deletePhraseOverride(groupKey);
    await this.repo.insertAuditLog({
      targetType: 'phrase_group',
      targetKey: groupKey,
      action: 'reset',
      actor,
      reason,
      before: { count: existing.items.length, items: existing.items },
      after: { count: defaultItems.length, items: defaultItems },
    });
    await this.refreshCache();

    const groups = await this.listPhraseGroups();
    return groups.find((g) => g.key === groupKey)!;
  }

  async listAuditLogs(query: {
    targetType?: RuleAuditTarget;
    targetKey?: string;
    limit: number;
    offset: number;
  }): Promise<RuleAuditLogList> {
    const { items, total } = await this.repo.listAuditLogs(query);
    return RuleAuditLogListSchema.parse({
      items: items.map(toAuditDto),
      total,
      limit: query.limit,
      offset: query.offset,
    });
  }

  /** Hoàn tác một thay đổi trước đó về trạng thái `before` và ghi một bản ghi audit log mới (rollback). */
  async rollbackAudit(
    auditId: number,
    reason: string,
    actor: string,
  ): Promise<RuleAuditLog> {
    const target = await this.repo.getAuditLog(auditId);
    if (!target)
      throw new NotFoundException(`Không tìm thấy audit log #${auditId}`);
    if (!target.before)
      throw new BadRequestException(
        `Audit log #${auditId} không có trạng thái trước đó để hoàn tác`,
      );

    if (target.targetType === 'rule') {
      const entry = this.findRegistryEntry(target.targetKey);
      const current = await this.repo.getOverride(target.targetKey);
      const beforeSnapshot = {
        enabled: current?.enabled ?? true,
        level: current?.level ?? entry.defaultLevel,
        note: current?.note ?? null,
      };
      const restoredEnabled =
        typeof target.before.enabled === 'boolean'
          ? target.before.enabled
          : true;
      const restoredLevel = (target.before.level ??
        entry.defaultLevel) as ManagedRuleLevel;
      const restoredNote =
        typeof target.before.note === 'string' ? target.before.note : null;

      await this.repo.upsertOverride({
        _id: target.targetKey,
        ruleId: entry.id,
        enabled: restoredEnabled,
        level: restoredLevel,
        note: restoredNote,
        updatedBy: actor,
        updatedAt: new Date().toISOString(),
      });
      const log = await this.repo.insertAuditLog({
        targetType: 'rule',
        targetKey: target.targetKey,
        action: 'rollback',
        actor,
        reason: `[Hoàn tác #${auditId}] ${reason}`,
        before: beforeSnapshot,
        after: {
          enabled: restoredEnabled,
          level: restoredLevel,
          note: restoredNote,
        },
      });
      await this.refreshCache();
      return toAuditDto(log);
    }

    // phrase_group rollback
    const defaults = loadDefaultRuleConfig() as unknown as Record<
      string,
      string[]
    >;
    const current = await this.repo.getPhraseOverride(target.targetKey);
    const currentItems = current?.items ?? defaults[target.targetKey] ?? [];
    const restoredItems = Array.isArray(target.before.items)
      ? (target.before.items as string[])
      : (defaults[target.targetKey] ?? []);

    await this.repo.upsertPhraseOverride({
      _id: target.targetKey,
      items: restoredItems,
      updatedBy: actor,
      updatedAt: new Date().toISOString(),
    });
    const log = await this.repo.insertAuditLog({
      targetType: 'phrase_group',
      targetKey: target.targetKey,
      action: 'rollback',
      actor,
      reason: `[Hoàn tác #${auditId}] ${reason}`,
      before: { count: currentItems.length, items: currentItems },
      after: { count: restoredItems.length, items: restoredItems },
    });
    await this.refreshCache();
    return toAuditDto(log);
  }

  async healthSummary(days = 30): Promise<RuleHealthSummary> {
    const clampedDays = Math.min(Math.max(days, 1), 365);
    const sinceIso = new Date(
      Date.now() - clampedDays * 24 * 60 * 60 * 1000,
    ).toISOString();

    const [overrides, execLogs] = await Promise.all([
      this.repo.listOverrides(),
      this.repo.listExecutionLogsSince(sinceIso),
    ]);

    const registryById = new Map<string, RegistryRuleEntry>();
    for (const r of getRuleRegistry()) {
      if (!registryById.has(r.id)) registryById.set(r.id, r);
    }

    const checksById = new Map<string, number>();
    const failsById = new Map<string, number>();
    const lastSeenById = new Map<string, string>();
    const recentAlerts: {
      ruleId: string;
      message: string;
      level: ManagedRuleLevel;
      createdAt: string;
    }[] = [];
    let totalFindings = 0;

    for (const log of execLogs) {
      for (const rid of log.ruleIds) {
        checksById.set(rid, (checksById.get(rid) ?? 0) + 1);
      }
      const failedInRun = new Set<string>();
      for (const f of log.findings) {
        totalFindings += 1;
        failedInRun.add(f.ruleId);
        if (!lastSeenById.has(f.ruleId)) {
          lastSeenById.set(f.ruleId, log.createdAt);
        }
        if (recentAlerts.length < 15) {
          recentAlerts.push({
            ruleId: f.ruleId,
            message: f.message,
            level: f.level,
            createdAt: log.createdAt,
          });
        }
      }
      for (const rid of failedInRun) {
        failsById.set(rid, (failsById.get(rid) ?? 0) + 1);
      }
    }

    const topViolated = Array.from(failsById.entries())
      .map(([ruleId, failedCount]) => {
        const reg = registryById.get(ruleId);
        const totalChecks = Math.max(checksById.get(ruleId) ?? 0, failedCount);
        return {
          ruleId,
          module: reg?.module ?? null,
          title: reg?.title ?? `Quy tắc ${ruleId}`,
          level: reg?.defaultLevel ?? 'B',
          totalChecks,
          failedCount,
          failRate: Number(((failedCount / totalChecks) * 100).toFixed(1)),
          lastSeenAt: lastSeenById.get(ruleId) ?? null,
        };
      })
      .sort((a, b) => b.failedCount - a.failedCount)
      .slice(0, 20);

    return RuleHealthSummarySchema.parse({
      days: clampedDays,
      totalRuns: execLogs.length,
      totalFindings,
      overrideCount: overrides.length,
      disabledCount: overrides.filter((o) => !o.enabled).length,
      topViolated,
      recentAlerts,
    });
  }
}

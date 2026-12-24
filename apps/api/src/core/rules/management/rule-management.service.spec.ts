import { testMongo } from '../../db/testing';
import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import type { Rule } from '../engine/types';
import { RuleManagementRepo } from './rule-management.repo';
import { RuleManagementService } from './rule-management.service';
import { getRuleRegistry } from './rule-registry';

describe('RuleManagementService', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;
  let repo: RuleManagementRepo;
  let service: RuleManagementService;

  beforeEach(async () => {
    mongo = await testMongo();
    repo = new RuleManagementRepo(mongo.db);
    service = new RuleManagementService(mongo.db, repo);
    await service.onModuleInit();
  });

  afterEach(async () => {
    service.onModuleDestroy();
    await mongo.close();
  });

  it('extracts rules across all modules from live codebase', async () => {
    const registry = getRuleRegistry();
    const modules = new Set(registry.map((r) => r.module));
    expect(modules.has('keyword_research')).toBe(true);
    expect(modules.has('competitor_research')).toBe(true);
    expect(modules.has('outline')).toBe(true);
    expect(modules.has('article')).toBe(true);
    expect(modules.has('export_edit')).toBe(true);
    expect(modules.has('judge')).toBe(true);

    const list = await service.listRules({ module: 'competitor_research' });
    expect(list.total).toBeGreaterThan(0);
    expect(list.items.every((r) => r.module === 'competitor_research')).toBe(
      true,
    );

    const all = await service.listRules({});
    const page1 = await service.listRules({ limit: 10, page: 1 });
    const page2 = await service.listRules({ limit: 10, page: 2 });
    expect(page1.total).toBe(all.total);
    expect(page1.items).toHaveLength(10);
    expect(page1.page).toBe(1);
    expect(page1.limit).toBe(10);
    expect(page2.items[0]?.key).toBe(all.items[10]?.key);
  });

  it('updates rule override, applies live in runRules, records audit log, and supports rollback & reset', async () => {
    const targetKey = 'outline:outline:OL-01';
    const sampleRule: Rule<string> = {
      id: 'OL-01',
      level: 'B',
      enforce: ['C'],
      check: () => [{ ruleId: 'OL-01', level: 'B', message: 'Tiêu đề ngắn' }],
    };

    // 1. Downgrade B -> W
    const updated = await service.updateRule(
      targetKey,
      {
        enabled: true,
        level: 'W',
        note: 'Theo dõi kỳ T12',
        reason: 'Hạ xuống cảnh báo để theo dõi tỷ lệ pass',
      },
      'lead@hupuna.com',
    );
    expect(updated.level).toBe('W');
    expect(updated.hasOverride).toBe(true);

    const reportWarn = await runRules([sampleRule], 'test', loadRuleConfig());
    expect(reportWarn.passed).toBe(true); // W không chặn
    expect(reportWarn.findings[0]?.level).toBe('W');

    // 2. Disable rule -> skipped completely
    await service.updateRule(
      targetKey,
      { enabled: false, reason: 'Tạm tắt trong đợt thử nghiệm' },
      'lead@hupuna.com',
    );
    const reportDisabled = await runRules(
      [sampleRule],
      'test',
      loadRuleConfig(),
    );
    expect(reportDisabled.findings).toHaveLength(0);

    // 3. Audit log recorded 2 updates -> rollback #2 restores enabled: true, level: W
    const audits = await service.listAuditLogs({
      targetKey,
      limit: 10,
      offset: 0,
    });
    expect(audits.total).toBe(2);
    const latestAudit = audits.items[0];
    expect(latestAudit.action).toBe('update');

    const rollbackLog = await service.rollbackAudit(
      latestAudit.id,
      'Bật lại sau thử nghiệm',
      'admin@hupuna.com',
    );
    expect(rollbackLog.action).toBe('rollback');

    const afterRollback = await service.listRules({ q: 'OL-01' });
    const ol01 = afterRollback.items.find((r) => r.key === targetKey);
    expect(ol01?.enabled).toBe(true);
    expect(ol01?.level).toBe('W');

    // 4. Reset to code default
    const reset = await service.resetRule(
      targetKey,
      'Quay về chuẩn mặc định sau khi kết thúc kỳ rà soát',
      'admin@hupuna.com',
    );
    expect(reset.hasOverride).toBe(false);
    expect(reset.level).toBe('W');
  });

  it('updates and rolls back phrase group overrides and reflects in loadRuleConfig', async () => {
    const updated = await service.updatePhraseGroup(
      'banned',
      {
        items: ['cụm từ cấm thử nghiệm'],
        reason: 'Bổ sung cụm từ cấm kỳ rà soát T12',
      },
      'seo@hupuna.com',
    );
    expect(updated.hasOverride).toBe(true);
    expect(updated.items).toEqual(['cụm từ cấm thử nghiệm']);
    expect(loadRuleConfig().banned).toEqual(['cụm từ cấm thử nghiệm']);

    const audits = await service.listAuditLogs({
      targetType: 'phrase_group',
      targetKey: 'banned',
      limit: 5,
      offset: 0,
    });
    expect(audits.total).toBe(1);

    await service.rollbackAudit(
      audits.items[0].id,
      'Hoàn tác lại bộ từ cấm cũ',
      'lead@hupuna.com',
    );
    expect(loadRuleConfig().banned.length).toBeGreaterThan(1);

    const reset = await service.resetPhraseGroup(
      'banned',
      'Xóa override để dùng file mặc định',
      'lead@hupuna.com',
    );
    expect(reset.hasOverride).toBe(false);
  });

  it('records execution logs and builds periodic health summary', async () => {
    await repo.insertExecutionLog({
      ruleIds: ['OL-01', 'OL-03'],
      findings: [{ ruleId: 'OL-01', level: 'B', message: 'Tiêu đề quá dài' }],
      passed: false,
    });
    await repo.insertExecutionLog({
      ruleIds: ['OL-01', 'OL-03'],
      findings: [],
      passed: true,
    });

    const summary = await service.healthSummary(30);
    expect(summary.totalRuns).toBe(2);
    expect(summary.totalFindings).toBe(1);
    expect(summary.topViolated[0]?.ruleId).toBe('OL-01');
    expect(summary.topViolated[0]?.failRate).toBe(50);
  });
});

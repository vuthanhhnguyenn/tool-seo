import { getRuleRegistry } from './rule-registry';
import { RulePlaygroundService } from './rule-playground.service';

describe('RulePlaygroundService', () => {
  const fakeManagement = {
    listRules: jest.fn().mockResolvedValue({ items: [], total: 0, days: 30 }),
    listPhraseGroups: jest.fn().mockResolvedValue([]),
  };

  it('runs real article rule sandbox without polluting execution stats', async () => {
    const svc = new RulePlaygroundService(fakeManagement as never, null);

    // G-01 should catch fabricated price/freeship when facts is empty
    const bad = await svc.runSandbox(
      { mode: 'single', ruleKey: 'article:source:G-01' },
      'Hộp carton Hupuna giá chỉ 2.500đ và cam kết freeship toàn quốc.',
      { focusKeyword: 'hộp carton', facts: '', competitorSample: '' },
    );
    expect(bad.supported).toBe(true);
    expect(bad.passed).toBe(false);
    expect(bad.findings.length).toBeGreaterThan(0);

    // Clean sentence should pass G-01
    const good = await svc.runSandbox(
      { mode: 'single', ruleKey: 'article:source:G-01' },
      'Hộp carton 3 lớp sóng B dùng đóng hàng quần áo và phụ kiện nhẹ.',
      { focusKeyword: 'hộp carton', facts: '', competitorSample: '' },
    );
    expect(good.supported).toBe(true);
    expect(good.passed).toBe(true);
    expect(good.findings).toHaveLength(0);
  });

  it('runs article suite sandbox and detects banned chatbot phrases', async () => {
    const svc = new RulePlaygroundService(fakeManagement as never, null);
    const res = await svc.runSandbox(
      { mode: 'suite', suite: 'article' },
      'Trong thời đại ngày nay, hãy cùng tìm hiểu giải pháp hộp carton hoàn hảo số 1.',
      { focusKeyword: 'hộp carton', facts: '', competitorSample: '' },
    );
    expect(res.supported).toBe(true);
    expect(res.findings.length).toBeGreaterThan(0);
  });

  it('gracefully marks judge rules as unsupported for text sandbox', async () => {
    const svc = new RulePlaygroundService(fakeManagement as never, null);
    const judgeEntry = getRuleRegistry().find((r) => r.module === 'judge');
    expect(judgeEntry).toBeDefined();
    const res = await svc.runSandbox(
      { mode: 'single', ruleKey: judgeEntry!.key },
      'Đoạn văn mẫu kiểm tra',
    );
    expect(res.supported).toBe(false);
    expect(res.note).toBeTruthy();
  });
});

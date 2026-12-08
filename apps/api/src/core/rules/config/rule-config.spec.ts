import { loadRuleConfig } from './rule-config';

describe('loadRuleConfig', () => {
  const c = loadRuleConfig();
  it('loads Phụ lục A groups', () => {
    expect(c.banned).toContain('hãy cùng tìm hiểu');
    expect(c.superlatives).toContain('tốt nhất');
    expect(c.connectors).toContain('Bên cạnh đó');
    expect(c.chatbot).toContain('chắc chắn rồi');
    expect(c.vagueAuthority).toContain('các chuyên gia cho rằng');
  });
  it('the level-3 phrase lists carry the commitment wording of spec §7', () => {
    expect(c.commitments).toContain('miễn phí');
  });
  it('drops the phrase groups of the removed rules', () => {
    expect(Object.keys(c)).not.toContain('superlativeAllow');
    expect(Object.keys(c)).not.toContain('dataOnly');
  });
  it('fixes the voice', () =>
    expect(c.voice).toEqual({ self: 'Hupuna', reader: 'bạn' }));
  it('stores entries in NFC', () =>
    expect(c.banned.every((p) => p === p.normalize('NFC'))).toBe(true));
});

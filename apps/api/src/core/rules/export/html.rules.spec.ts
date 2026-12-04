import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import { htmlRules } from './html.rules';

const cfg = loadRuleConfig();
const pass = async (html: string) =>
  (await runRules(htmlRules, html, cfg)).passed;

describe('EX-05 html whitelist', () => {
  it('accepts allowed tags', async () =>
    expect(
      await pass(
        '<h2>Thông số</h2><p>Dày <strong>17 µm</strong>.</p><ul><li>a</li></ul><img src="a.jpg" alt="Cuộn màng">',
      ),
    ).toBe(true));
  it('rejects a style attribute', async () =>
    expect(await pass('<p style="color:red">x</p>')).toBe(false));
  it('rejects script', async () =>
    expect(await pass('<script>alert(1)</script>')).toBe(false));
  it('rejects comments', async () =>
    expect(await pass('<p>x</p><!-- ghi chú -->')).toBe(false));
  it('rejects div and a', async () =>
    expect(await pass('<div><a href="x">y</a></div>')).toBe(false));
  it('rejects class on img', async () =>
    expect(await pass('<img src="a" alt="b" class="c">')).toBe(false));
});

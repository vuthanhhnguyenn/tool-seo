// Checks before a research run starts (spec rules §6).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Finding, Level, Rule } from '../../../core/rules/engine/types';

export type PreflightInput = {
  products: { name: string; attributes: unknown[]; description: string }[];
  competitors: string[];
  promptFiles: string[];
};

const PROMPTS = join(__dirname, '../../../../prompts');

const rule = (
  id: string,
  level: Level,
  check: (i: PreflightInput) => string[],
): Rule<PreflightInput> => ({
  id,
  level,
  enforce: ['C'],
  check: (i): Finding[] =>
    check(i).map((message) => ({ ruleId: id, level, message })),
});

export const preflightRules: Rule<PreflightInput>[] = [
  rule('PF-01', 'B', (i) =>
    i.products.length
      ? []
      : ['Nhóm sản phẩm chưa có sản phẩm nào, hãy đồng bộ website'],
  ),
  rule('PF-04', 'W', (i) => {
    const attrs = i.products.filter((p) => !p.attributes.length).length;
    const desc = i.products.filter((p) => !p.description).length;
    return [
      ...(attrs ? [`${attrs} sản phẩm thiếu thuộc tính`] : []),
      ...(desc ? [`${desc} sản phẩm thiếu mô tả`] : []),
    ];
  }),
  rule('PF-06', 'B', (i) =>
    i.promptFiles
      .filter((f) => !existsSync(join(PROMPTS, f)))
      .map((f) => `Thiếu prompt ${f}`),
  ),
  rule('PF-08', 'W', (i) =>
    i.competitors.length ? [] : ['Danh sách đối thủ đang trống'],
  ),
];

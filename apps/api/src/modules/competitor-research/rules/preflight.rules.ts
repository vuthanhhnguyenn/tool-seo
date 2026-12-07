// Preflight checks for competitor research AI steps (spec rules §6 & §8 bước 9).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Finding, Level, Rule } from '../../../core/rules/engine/types';

export type CompetitorPreflightInput = {
  productCount: number;
  crawledPageCount: number;
  promptFiles: string[];
};

const PROMPTS = join(__dirname, '../../../../prompts');

const rule = (
  id: string,
  level: Level,
  check: (i: CompetitorPreflightInput) => string[],
): Rule<CompetitorPreflightInput> => ({
  id,
  level,
  enforce: ['C'],
  check: (i): Finding[] =>
    check(i).map((message) => ({ ruleId: id, level, message })),
});

export const competitorPreflightRules: Rule<CompetitorPreflightInput>[] = [
  rule('PF-01', 'W', (i) =>
    i.productCount > 0
      ? []
      : [
          'Catalog chưa có sản phẩm nào; AI đánh giá sẽ thiếu thông tin đối chiếu sản phẩm Hupuna',
        ],
  ),
  rule('PF-06', 'B', (i) =>
    i.promptFiles
      .filter((f) => !existsSync(join(PROMPTS, f)))
      .map((f) => `Thiếu file prompt ${f}`),
  ),
  rule('CO-06', 'W', (i) =>
    i.crawledPageCount >= 3
      ? []
      : [
          `Chỉ đọc được ${i.crawledPageCount} trang đối thủ (< 3 trang); không kết luận chắc chắn "Mục bắt buộc"`,
        ],
  ),
];

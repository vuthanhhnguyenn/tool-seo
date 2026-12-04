// Real-key smoke test: each provider+tier writes one short Vietnamese paragraph in strict JSON.
// Usage: npm run llm:smoke -w @seo/api
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { loadEnv } from '../src/core/config/env';
import { createProvider } from '../src/core/llm/create-provider';
import { providersFromEnv } from '../src/core/llm/providers.config';
import { toStrictSchema } from '../src/core/llm/strict-schema';

if (existsSync('.env')) process.loadEnvFile();
const schema = z.object({ doan: z.string() });

async function main() {
  for (const cfg of providersFromEnv(loadEnv(process.env))) {
    for (const tier of ['write', 'lite'] as const) {
      const started = Date.now();
      try {
        const r = await createProvider(cfg).generate({
          tier,
          system:
            'Bạn viết tiếng Việt có dấu, giọng tự nhiên, xưng "Hupuna", gọi người đọc là "bạn". Chỉ trả JSON.',
          prompt:
            'Viết một đoạn khoảng 80 từ giới thiệu màng PE quấn tay dùng đóng hàng cho shop online. Không dùng số liệu.',
          schemaName: 'doan_van',
          jsonSchema: toStrictSchema(schema),
          temperature: 0.5,
          maxOutputTokens: 2500,
        });
        const parsed = schema.safeParse(JSON.parse(r.text));
        const doan = parsed.success ? parsed.data.doan : '';
        const diacritics =
          /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/i.test(
            doan,
          );
        console.log(
          `${r.model} [${tier}] json=${parsed.success} dau=${diacritics} ${Date.now() - started}ms\n  ${doan.slice(0, 220)}\n`,
        );
      } catch (e) {
        console.log(`${cfg.name} [${tier}] LỖI: ${(e as Error).message}\n`);
      }
    }
  }
}
void main();

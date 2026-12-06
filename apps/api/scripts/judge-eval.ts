// ME-02: measure the judge on hand-written golden samples. Real AI calls.
// Usage: npm run judge:eval -w @seo/api -- [WR-43 ...]   (exits 1 if any rule is under 90%)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { loadEnv } from '../src/core/config/env';
import { AiCallService } from '../src/core/llm/ai-call.service';
import { createChain } from '../src/core/llm/create-provider';
import { judge } from '../src/core/rules/judge/judge';

if (existsSync('.env')) process.loadEnvFile();
const GOLDEN = resolve(__dirname, '../src/core/rules/judge/golden');
type Golden = {
  ruleId: string;
  samples: {
    violates: boolean;
    text: string;
    sources?: { id: string; text: string }[];
  }[];
};

async function main() {
  // A throwaway log sink, like the old :memory: SQLite: eval calls are not kept.
  const memory = await MongoMemoryServer.create();
  const client = new MongoClient(memory.getUri());
  await client.connect();
  const db = client.db('judge-eval');
  // No fallback here: a score from another model would be recorded as this one.
  const env = {
    ...loadEnv(process.env),
    GROQ_API_KEY: '',
    OPENROUTER_API_KEY: '',
  };
  const ai = new AiCallService(createChain(env), db);
  let failed = false;
  const only = process.argv.slice(2);
  for (const file of readdirSync(GOLDEN).filter((f) => f.endsWith('.json'))) {
    const g = JSON.parse(readFileSync(join(GOLDEN, file), 'utf8')) as Golden;
    if (only.length && !only.includes(g.ruleId)) continue;
    const results: { ok: boolean; note: string }[] = [];
    // A few samples at a time: one call can take close to a minute.
    for (let i = 0; i < g.samples.length; i += 5) {
      results.push(
        ...(await Promise.all(
          g.samples.slice(i, i + 5).map(async (s, j) => {
            const findings = await judge(
              ai,
              [g.ruleId],
              s.text,
              s.sources ?? [],
              'eval',
            );
            const error = findings.find((f) =>
              f.message.startsWith('CHECK_ERROR'),
            );
            const flagged =
              !error && findings.some((f) => f.ruleId === g.ruleId);
            const ok = !error && flagged === s.violates;
            const why =
              error?.message ?? findings[0]?.message ?? 'không phát hiện';
            return {
              ok,
              note: `  sai #${i + j + 1} (mẫu ${s.violates ? 'vi phạm' : 'sạch'}): ${s.text}
    judge: ${why}`,
            };
          }),
        )),
      );
    }
    const right = results.filter((r) => r.ok).length;
    const acc = right / g.samples.length;
    if (acc < 0.9) failed = true;
    console.log(
      `${g.ruleId}: ${right}/${g.samples.length} (${Math.round(acc * 100)}%)`,
    );
    for (const r of results) if (!r.ok) console.log(r.note);
  }
  await client.close();
  await memory.stop();
  process.exit(failed ? 1 : 0);
}
void main();

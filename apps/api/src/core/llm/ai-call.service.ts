import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { z } from 'zod';
import type { Db } from 'mongodb';
import { CORE, type AiCallDoc } from '../db/collections';
import { nextId } from '../db/counters';
import { MONGO } from '../db/mongo.module';
import { LlmError, type LlmProvider, type ModelTier } from './llm.type';
import { toStrictSchema } from './strict-schema';

export const LLM_PROVIDER = 'LLM_PROVIDER';
const PROMPTS_DIR = resolve(__dirname, '../../../prompts');
const MAX_PARSE_RETRIES = 2;
const DEFAULT_MAX_OUTPUT = 4000;

export type AiCallOptions<T> = {
  researchRunId?: number;
  task: string;
  tier: ModelTier;
  promptFile: string;
  vars: Record<string, string>;
  schema: z.ZodType<T>;
  temperature: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  ruleSetVersion?: string;
};

/** G-12: data goes inside <du_lieu>; a closing tag inside the data must not end the block. */
const wrap = (name: string, value: string) =>
  `<du_lieu ten="${name}">${value.replace(/<\/?du_lieu[^>]*>/gi, '[thẻ bị loại]')}</du_lieu>`;

/** Every AI call: prompt file + data vars, strict JSON schema, zod validation, retries, ai_calls log. */
@Injectable()
export class AiCallService {
  constructor(
    @Inject(LLM_PROVIDER) private readonly provider: LlmProvider,
    @Inject(MONGO) private readonly db: Db,
  ) {}

  async call<T>(o: AiCallOptions<T>): Promise<T> {
    const deadlineAt =
      o.timeoutMs === undefined ? undefined : Date.now() + o.timeoutMs;
    const file = readFileSync(resolve(PROMPTS_DIR, o.promptFile), 'utf8');
    const promptVersion = createHash('sha256')
      .update(file)
      .digest('hex')
      .slice(0, 12);
    const [system, ...rest] = file.split(/^---\s*$/m);
    const body = rest
      .join('---')
      .replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
        name in o.vars ? wrap(name, o.vars[name]) : `{{${name}}}`,
      );
    const jsonSchema = toStrictSchema(o.schema);

    let hint = '';
    for (let attempt = 0; attempt <= MAX_PARSE_RETRIES; attempt++) {
      const callStartedAt = Date.now();
      const timeoutMs =
        deadlineAt === undefined ? undefined : deadlineAt - Date.now();
      if (timeoutMs !== undefined && timeoutMs <= 0)
        throw new LlmError('HTTP', 'AI: hết thời gian xử lý');
      const prompt = body.trim() + hint;
      const log = async (
        model: string,
        output: string | null,
        ok: boolean,
        error: string | null,
        usage?: { inputTokens?: number; outputTokens?: number },
      ): Promise<void> => {
        await this.db.collection<AiCallDoc>(CORE.aiCalls).insertOne({
          _id: await nextId(this.db, CORE.aiCalls),
          task: o.task,
          ...(o.researchRunId !== undefined
            ? { researchRunId: o.researchRunId, parseRetry: attempt }
            : {}),
          model,
          promptVersion,
          ruleSetVersion: o.ruleSetVersion ?? null,
          input: JSON.stringify({ system: system.trim(), prompt }),
          output,
          ok,
          error,
          durationMs: Date.now() - callStartedAt,
          inputTokens: usage?.inputTokens ?? null,
          outputTokens: usage?.outputTokens ?? null,
          createdAt: new Date().toISOString(),
        });
      };

      let text: string;
      let model = 'unknown';
      let usage: { inputTokens?: number; outputTokens?: number } | undefined;
      try {
        const r = await this.provider.generate({
          task: o.task,
          tier: o.tier,
          system: system.trim(),
          prompt,
          schemaName: o.task.replace(/[^a-zA-Z0-9_-]/g, '_'),
          jsonSchema,
          temperature: o.temperature,
          maxOutputTokens: o.maxOutputTokens ?? DEFAULT_MAX_OUTPUT,
          timeoutMs,
        });
        text = r.text;
        model = r.model;
        usage = {
          inputTokens: r.inputTokens,
          outputTokens: r.outputTokens,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await log(model, null, false, message);
        if (
          error instanceof LlmError &&
          (error.code === 'SCHEMA' || error.code === 'EMPTY') &&
          attempt < MAX_PARSE_RETRIES
        ) {
          hint = `\n\nLần trước sai: ${message}. Chỉ trả JSON đúng schema.`;
          continue;
        }
        throw error;
      }

      let problem: string;
      try {
        const parsed = o.schema.safeParse(JSON.parse(stripFence(text)));
        if (parsed.success) {
          await log(model, text, true, null, usage);
          return parsed.data;
        }
        problem = parsed.error.issues
          .map((i) => `${i.path.join('.')}: ${i.message}`)
          .join('; ');
      } catch {
        problem = 'không phải JSON';
      }
      await log(model, text, false, problem, usage);
      hint = `\n\nLần trước sai: ${problem}. Chỉ trả JSON đúng schema.`;
    }
    throw new Error(
      `AI trả JSON sai sau ${MAX_PARSE_RETRIES + 1} lần (${o.task})`,
    );
  }
}

/** Some models wrap the JSON in a ```json fence even when asked not to. */
export function stripFence(text: string): string {
  const m = /^\s*```[a-zA-Z]*\s*\n([\s\S]*?)\n?```\s*$/.exec(text);
  return m ? m[1] : text;
}

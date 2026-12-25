import { Injectable } from '@nestjs/common';
import type { ClaudeModel } from '@seo/shared';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ClaudeCliRunner, type ClaudeEffort } from './claude-cli.runner';
import type { CliImage } from './cli-image';
import type { CliEvent } from './cli-output';
import { ThreadStore } from './thread.store';

/** Each run is a whole Claude Code process, and the smallest server has 512 MB. */
const AT_ONCE = 2;
const SYSTEM = readFileSync(
  resolve(__dirname, '../../../prompts/claude-cli/complete.md'),
  'utf8',
);

type Outcome = Extract<CliEvent, { type: 'result' | 'error' }>;

/** Single answers for the writing pages: no tools, no conversation. The Writer builds the prompt and checks the answer. */
@Injectable()
export class Completions {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly runner: ClaudeCliRunner,
    private readonly store: ThreadStore,
  ) {}

  async complete(
    input: {
      model: ClaudeModel;
      prompt: string;
      /**
       * What stays the same from call to call: Claude keeps it and reads it again at a small part
       * of the price, which the text of `prompt` never gets.
       */
      system?: string;
      effort?: ClaudeEffort;
      images?: CliImage[];
      signal: AbortSignal;
      /** Lets this one answer look things up on the web. */
      web?: boolean;
    },
    onText: (text: string) => void,
  ): Promise<Outcome | null> {
    if (!(await this.store.isActive()))
      return {
        type: 'error',
        code: 'other',
        message: 'Trợ lý riêng đang tắt. Hãy bật lại trước.',
      };
    if (this.running >= AT_ONCE)
      await new Promise<void>((next) => this.waiting.push(next));
    else this.running++;
    try {
      // The reader may have left while this call waited.
      if (input.signal.aborted) return null;
      return await this.runner.run(
        {
          ...input,
          systemPrompt: input.system
            ? `${SYSTEM.trim()}\n\n${input.system}`
            : SYSTEM,
          web: input.web ?? false,
          sessionId: null,
          resume: false,
          tools: null,
        },
        (event) => {
          if (event.type === 'delta') onText(event.text);
        },
      );
    } finally {
      // The place goes straight to the next in line.
      const next = this.waiting.shift();
      if (next) next();
      else this.running--;
    }
  }
}

import {
  Injectable,
  type NestMiddleware,
  type OnModuleInit,
} from '@nestjs/common';
import { ClaudeModelSchema, type ClaudeModel } from '@seo/shared';
import type { NextFunction, Request, Response } from 'express';
import {
  LlmError,
  type LlmRequest,
  type LlmResponse,
} from '../../core/llm/llm.type';
import { OwnerModel } from '../../core/llm/owner-model';
import { runModels, withRunModels } from '../../core/llm/run-models';
import { Completions } from './completions';
import { OwnerGuard } from './owner.guard';

/** Starting the program alone takes seconds, so limits meant for a fast API are too short for it. */
const MIN_TIMEOUT_MS = 5 * 60_000;

/** Keyword and competitor research with the owner's Claude: checks their password, then answers the AI steps. */
@Injectable()
export class OwnerAnalysis implements NestMiddleware, OnModuleInit {
  constructor(
    private readonly guard: OwnerGuard,
    private readonly owner: OwnerModel,
    private readonly completions: Completions,
  ) {}

  onModuleInit(): void {
    this.owner.use((model, req) => this.answer(model, req));
  }

  use(req: Request, _res: Response, next: NextFunction): void {
    const model = ClaudeModelSchema.safeParse(req.headers['x-claude-model']);
    if (!model.success) return next();
    this.guard.check(req.headers['x-admin-password']);
    // The job keeps the choice only, never the password.
    withRunModels({ ...runModels(), claude: model.data }, next);
  }

  private async answer(
    model: ClaudeModel,
    req: LlmRequest,
  ): Promise<LlmResponse> {
    const signal = AbortSignal.timeout(
      Math.max(req.timeoutMs ?? 0, MIN_TIMEOUT_MS),
    );
    const prompt = [
      req.prompt,
      'Trả lời bằng đúng một đối tượng JSON khớp schema dưới đây. Không thêm chữ nào trước hoặc sau, không bọc trong khối mã.',
      `<schema>${JSON.stringify(req.jsonSchema)}</schema>`,
    ].join('\n\n');
    const outcome = await this.completions.complete(
      { model, system: req.system, prompt, signal },
      () => undefined,
    );
    if (!outcome)
      throw new LlmError('HTTP', 'Claude của bạn: hết thời gian xử lý');
    if (outcome.type === 'error')
      throw new LlmError('HTTP', `Claude của bạn: ${outcome.message}`);
    const { text } = outcome;
    return {
      text: text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1) || text,
      model: `claude-cli/${model}`,
    };
  }
}

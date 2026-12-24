import { Injectable } from '@nestjs/common';
import type { ClaudeModel } from '@seo/shared';
import { LlmError, type LlmRequest, type LlmResponse } from './llm.type';

type Answer = (model: ClaudeModel, req: LlmRequest) => Promise<LlmResponse>;

/** The owner's own Claude, for runs they opened with their password. The claude-cli plugin supplies it. */
@Injectable()
export class OwnerModel {
  private answer: Answer | null = null;

  use(answer: Answer): void {
    this.answer = answer;
  }

  generate(model: ClaudeModel, req: LlmRequest): Promise<LlmResponse> {
    if (!this.answer)
      return Promise.reject(
        new LlmError('HTTP', 'Máy chủ này chưa có Trợ lý riêng.'),
      );
    return this.answer(model, req);
  }
}

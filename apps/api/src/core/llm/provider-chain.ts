import {
  LlmError,
  type LlmProvider,
  type LlmRequest,
  type LlmResponse,
} from './llm.type';

/** Tries providers in order; moves on only when a provider is out of quota or failing. */
export class ProviderChain implements LlmProvider {
  constructor(private readonly providers: LlmProvider[]) {}

  async generate(req: LlmRequest): Promise<LlmResponse> {
    let last: unknown = new LlmError('HTTP', 'Không có nhà cung cấp AI nào');
    for (const p of this.providers) {
      try {
        return await p.generate(req);
      } catch (error) {
        last = error;
        const movable =
          error instanceof LlmError &&
          (error.code === 'RATE_LIMITED' || error.code === 'HTTP');
        if (!movable) throw error;
      }
    }
    throw last;
  }
}

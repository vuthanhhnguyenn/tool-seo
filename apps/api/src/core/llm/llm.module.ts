import { Global, Module } from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import { AiCallService, LLM_PROVIDER } from './ai-call.service';
import { LlmError, type LlmProvider } from './llm.type';
import { createChain } from './create-provider';

@Global()
@Module({
  providers: [
    {
      provide: LLM_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env): LlmProvider => {
        // Without any AI key the API still starts; AI calls then fail closed with a clear error.
        try {
          return createChain(env);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          return {
            generate: () => Promise.reject(new LlmError('HTTP', message)),
          };
        }
      },
    },
    AiCallService,
  ],
  exports: [AiCallService],
})
export class LlmModule {}

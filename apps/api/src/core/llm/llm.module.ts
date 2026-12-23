import { Global, Module } from '@nestjs/common';
import { AiCallService, LLM_PROVIDER } from './ai-call.service';
import { AiSettingsController } from './ai-settings.controller';
import { AiSettingsService } from './ai-settings.service';
import { RoutedProvider } from './routed-provider';

@Global()
@Module({
  controllers: [AiSettingsController],
  providers: [
    AiSettingsService,
    { provide: LLM_PROVIDER, useClass: RoutedProvider },
    AiCallService,
  ],
  exports: [AiCallService, AiSettingsService],
})
export class LlmModule {}

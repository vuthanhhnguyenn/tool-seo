import {
  Global,
  Module,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';
import { AiCallService, LLM_PROVIDER } from './ai-call.service';
import { AiModelsController } from './ai-models.controller';
import { AiSettingsController } from './ai-settings.controller';
import { AiSettingsService } from './ai-settings.service';
import { OwnerModel } from './owner-model';
import { RoutedProvider } from './routed-provider';
import { runModelsMiddleware } from './run-models';

@Global()
@Module({
  controllers: [AiSettingsController, AiModelsController],
  providers: [
    AiSettingsService,
    OwnerModel,
    { provide: LLM_PROVIDER, useClass: RoutedProvider },
    AiCallService,
  ],
  exports: [AiCallService, AiSettingsService, OwnerModel],
})
export class LlmModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(runModelsMiddleware).forRoutes('*path');
  }
}

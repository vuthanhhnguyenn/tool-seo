import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ApiKeyGuard } from './auth/api-key.guard';
import { ENV, loadEnv } from './config/env';
import { CatalogModule } from './catalog/catalog.module';
import { DbModule } from './db/db.module';
import { HealthModule } from './health/health.module';
import { JobsModule } from './jobs/jobs.module';
import { LlmModule } from './llm/llm.module';
import { RedisModule } from './redis/redis.module';
import { ResearchModule } from './research/research.module';
import { RulesModule } from './rules/rules.module';

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: () => loadEnv(process.env) }],
  exports: [ENV],
})
class EnvModule {}

@Module({
  imports: [
    EnvModule,
    DbModule,
    RedisModule,
    HealthModule,
    JobsModule,
    LlmModule,
    RulesModule,
    CatalogModule,
    ResearchModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ApiKeyGuard }],
})
export class AppModule {}

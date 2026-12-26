import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ApiKeyGuard } from './core/auth/api-key.guard';
import { ENV, loadEnv } from './core/config/env';
import { CatalogModule } from './core/catalog/catalog.module';
import { MongoModule } from './core/db/mongo.module';
import { HealthModule } from './core/health/health.module';
import { JobsModule } from './core/jobs/jobs.module';
import { LlmModule } from './core/llm/llm.module';
import { RedisModule } from './core/redis/redis.module';
import { CompetitorResearchModule } from './modules/competitor-research/competitor-research.module';
import { ResearchModule } from './modules/keyword-research/research.module';
import { RulesModule } from './core/rules/rules.module';
import { WriterModule } from './core/writer/writer.module';
import { BatchesModule } from './modules/writing-batches/batches.module';
import { ArticleImagesModule } from './modules/article-images/article-images.module';
import { ImagesModule } from './modules/images/images.module';
import { ImageSourcesModule } from './modules/image-sources/image-sources.module';
import { SeoPipelineModule } from './modules/seo-pipeline/pipeline.module';
import { WordpressModule } from './modules/wordpress/wordpress.module';
import { ClaudeCliModule } from './plugins/claude-cli/claude-cli.module';

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: () => loadEnv(process.env) }],
  exports: [ENV],
})
class EnvModule {}

@Module({
  imports: [
    EnvModule,
    MongoModule,
    RedisModule,
    HealthModule,
    JobsModule,
    LlmModule,
    RulesModule,
    CatalogModule,
    WriterModule,
    ResearchModule,
    CompetitorResearchModule,
    BatchesModule,
    ArticleImagesModule,
    ImagesModule,
    ImageSourcesModule,
    SeoPipelineModule,
    WordpressModule,
    ClaudeCliModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ApiKeyGuard }],
})
export class AppModule {}

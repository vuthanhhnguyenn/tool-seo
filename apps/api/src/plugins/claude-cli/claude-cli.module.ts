import {
  Module,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';
import { CatalogModule } from '../../core/catalog/catalog.module';
import { WriterModule } from '../../core/writer/writer.module';
import { CompetitorResearchModule } from '../../modules/competitor-research/competitor-research.module';
import { ResearchModule } from '../../modules/keyword-research/research.module';
import { Completions } from './completions';
import { ArticleSaver } from './article-saver';
import { ClaudeCliController } from './claude-cli.controller';
import { ClaudeCliRunner } from './claude-cli.runner';
import { ClaudeCliService } from './claude-cli.service';
import { OwnerAnalysis } from './owner-analysis';
import { OwnerGuard } from './owner.guard';
import { PermissionStore } from './permission.store';
import { ResearchSource } from './research-source';
import { SkillStore } from './skill.store';
import { ThreadStore } from './thread.store';
import { ToolRunner } from './tools/tool-runner';
import { ToolServer } from './tools/tool-server';

@Module({
  imports: [
    CatalogModule,
    WriterModule,
    ResearchModule,
    CompetitorResearchModule,
  ],
  controllers: [ClaudeCliController],
  providers: [
    ClaudeCliService,
    ClaudeCliRunner,
    ThreadStore,
    ResearchSource,
    ArticleSaver,
    PermissionStore,
    SkillStore,
    Completions,
    OwnerGuard,
    OwnerAnalysis,
    ToolRunner,
    ToolServer,
  ],
})
export class ClaudeCliModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(OwnerAnalysis).forRoutes('research', 'competitors', 'rules');
  }
}

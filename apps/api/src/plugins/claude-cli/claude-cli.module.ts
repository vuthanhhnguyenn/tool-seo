import { Module } from '@nestjs/common';
import { CatalogModule } from '../../core/catalog/catalog.module';
import { CompetitorResearchModule } from '../../modules/competitor-research/competitor-research.module';
import { ResearchModule } from '../../modules/keyword-research/research.module';
import { ArticleSaver } from './article-saver';
import { ClaudeCliController } from './claude-cli.controller';
import { ClaudeCliRunner } from './claude-cli.runner';
import { ClaudeCliService } from './claude-cli.service';
import { ResearchSource } from './research-source';
import { ThreadStore } from './thread.store';

@Module({
  imports: [CatalogModule, ResearchModule, CompetitorResearchModule],
  controllers: [ClaudeCliController],
  providers: [
    ClaudeCliService,
    ClaudeCliRunner,
    ThreadStore,
    ResearchSource,
    ArticleSaver,
  ],
})
export class ClaudeCliModule {}

import { Module } from '@nestjs/common';
import { CatalogModule } from '../../core/catalog/catalog.module';
import { ClaudeCliController } from './claude-cli.controller';
import { ClaudeCliRunner } from './claude-cli.runner';
import { ClaudeCliService } from './claude-cli.service';
import { ThreadStore } from './thread.store';

@Module({
  imports: [CatalogModule],
  controllers: [ClaudeCliController],
  providers: [ClaudeCliService, ClaudeCliRunner, ThreadStore],
})
export class ClaudeCliModule {}

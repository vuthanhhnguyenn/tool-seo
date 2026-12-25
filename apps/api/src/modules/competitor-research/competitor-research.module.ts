// Steps 8 and 9: competitor research, page classification, candidate extraction & multi-AI review.
import { BullModule, InjectQueue } from '@nestjs/bullmq';
import {
  Inject,
  Module,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { Db } from 'mongodb';
import { ensureIndexes } from '../../core/db/indexes';
import { MONGO } from '../../core/db/mongo.module';
import { WriterModule } from '../../core/writer/writer.module';
import { CatalogModule } from '../../core/catalog/catalog.module';
import { COMPETITOR_QUEUE } from '../../core/jobs/queues';
import { SearchModule } from '../../core/search/search.module';
import { CandidateService } from './candidate.service';
import { ComparisonService } from './comparison.service';
import { CompetitorController } from './competitor.controller';
import {
  CompetitorProcessor,
  type CompetitorJob,
} from './competitor.processor';
import { CompetitorRepo } from './competitor.repo';
import { COMPETITOR_INDEXES } from './db/collections';
import { CompetitorService } from './competitor.service';
import { watchCompetitors } from './competitor.watch';
import { DomainKeywordsService } from './domain-keywords.service';
import { HandoffClient } from './handoff.client';
import { InsightService } from './insight.service';
import { MultiAiReviewService } from './multi-ai-review.service';
import { PageClassifierService } from './page-classifier.service';
import { PageFetcherService } from './page-fetcher.service';
import { ReadingService } from './reading.service';
import { ReferenceOutlineService } from './reference-outline.service';
import { SemanticKeywordsService } from './semantic-keywords.service';
import { SerpDiscoveryService } from './serp-discovery.service';
import { SitemapExplorerService } from './sitemap-explorer.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: COMPETITOR_QUEUE }),
    CatalogModule,
    SearchModule,
    WriterModule,
  ],
  controllers: [CompetitorController],
  providers: [
    CompetitorRepo,
    CompetitorService,
    HandoffClient,
    SerpDiscoveryService,
    CompetitorProcessor,
    PageFetcherService,
    ComparisonService,
    InsightService,
    DomainKeywordsService,
    PageClassifierService,
    CandidateService,
    MultiAiReviewService,
    ReadingService,
    ReferenceOutlineService,
    SemanticKeywordsService,
    SitemapExplorerService,
  ],
  exports: [CompetitorService],
})
export class CompetitorResearchModule implements OnModuleInit, OnModuleDestroy {
  private readonly watch: ReturnType<typeof watchCompetitors>;

  constructor(
    @Inject(MONGO) private readonly db: Db,
    @InjectQueue(COMPETITOR_QUEUE) queue: Queue<CompetitorJob>,
    repo: CompetitorRepo,
  ) {
    this.watch = watchCompetitors(queue, repo);
  }

  async onModuleInit(): Promise<void> {
    await ensureIndexes(this.db, COMPETITOR_INDEXES);
    this.watch.start();
  }

  onModuleDestroy(): void {
    this.watch.stop();
  }
}

// Steps 8 and 9: competitor research, page classification, candidate extraction & multi-AI review.
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { CatalogModule } from '../../core/catalog/catalog.module';
import { COMPETITOR_QUEUE } from '../../core/jobs/queues';
import { SearchModule } from '../../core/search/search.module';
import { CandidateService } from './candidate.service';
import { ComparisonService } from './comparison.service';
import { CompetitorController } from './competitor.controller';
import { CompetitorProcessor } from './competitor.processor';
import { CompetitorRepo } from './competitor.repo';
import { CompetitorService } from './competitor.service';
import { DomainKeywordsService } from './domain-keywords.service';
import { HandoffClient } from './handoff.client';
import { InsightService } from './insight.service';
import { MultiAiReviewService } from './multi-ai-review.service';
import { PageClassifierService } from './page-classifier.service';
import { PageFetcherService } from './page-fetcher.service';
import { ReferenceOutlineService } from './reference-outline.service';
import { SerpDiscoveryService } from './serp-discovery.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: COMPETITOR_QUEUE }),
    CatalogModule,
    SearchModule,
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
    ReferenceOutlineService,
  ],
  exports: [CompetitorService],
})
export class CompetitorResearchModule {}

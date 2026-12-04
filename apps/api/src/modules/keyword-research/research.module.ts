import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { CatalogModule } from '../../core/catalog/catalog.module';
import { RESEARCH_QUEUE } from '../../core/jobs/queues';
import { SearchModule } from '../../core/search/search.module';
import { ClusterService } from './cluster.service';
import { CollectService } from './collect.service';
import { FilterService } from './filter.service';
import { ResearchController } from './research.controller';
import { ResearchProcessor } from './research.processor';
import { ResearchRepo } from './research.repo';
import { ResearchService } from './research.service';
import { SerpStepService } from './serp-step.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: RESEARCH_QUEUE }),
    CatalogModule,
    SearchModule,
  ],
  controllers: [ResearchController],
  providers: [
    ResearchRepo,
    ResearchService,
    CollectService,
    FilterService,
    SerpStepService,
    ClusterService,
    ResearchProcessor,
  ],
})
export class ResearchModule {}

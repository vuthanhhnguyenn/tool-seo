import { BullModule } from '@nestjs/bullmq';
import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import type { Db } from 'mongodb';
import { CatalogModule } from '../../core/catalog/catalog.module';
import { RESEARCH_QUEUE } from '../../core/jobs/queues';
import {
  IDEAS_SOURCE,
  KEYWORD_TOOL,
  SearchModule,
  VOLUME_SOURCE,
  VOLUME_STORE,
} from '../../core/search/search.module';
import type {
  IdeasSource,
  VolumeSource,
  VolumeStore,
} from '../../core/search/volume';
import { CatalogService } from '../../core/catalog/catalog.service';
import { AiCallService } from '../../core/llm/ai-call.service';
import { ensureIndexes } from '../../core/db/indexes';
import { MONGO } from '../../core/db/mongo.module';
import { KEYWORD_INDEXES } from './db/collections';
import { VolumeService } from './volume.service';
import { ClusterService } from './cluster.service';
import { CollectService } from './collect.service';
import { FilterService } from './filter.service';
import { GroupService } from './group.service';
import { LocationService } from './location.service';
import { SuggestClient } from '../../core/search/suggest.client';
import { KeywordToolClient } from '../../core/search/keywordtool.client';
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
    {
      provide: CollectService,
      inject: [
        ResearchRepo,
        CatalogService,
        AiCallService,
        IDEAS_SOURCE,
        VOLUME_STORE,
        SuggestClient,
        KEYWORD_TOOL,
      ],
      useFactory: (
        r: ResearchRepo,
        catalog: CatalogService,
        ai: AiCallService,
        ideas: IdeasSource,
        store: VolumeStore,
        suggest: SuggestClient,
        tool: KeywordToolClient | null,
      ) => new CollectService(r, catalog, ai, ideas, store, suggest, tool),
    },
    GroupService,
    FilterService,
    LocationService,
    SerpStepService,
    ClusterService,
    ResearchProcessor,
    {
      provide: VolumeService,
      inject: [ResearchRepo, VOLUME_SOURCE, VOLUME_STORE],
      useFactory: (r: ResearchRepo, source: VolumeSource, store: VolumeStore) =>
        new VolumeService(r, source, store),
    },
  ],
})
export class ResearchModule implements OnModuleInit {
  constructor(@Inject(MONGO) private readonly db: Db) {}

  async onModuleInit(): Promise<void> {
    await ensureIndexes(this.db, KEYWORD_INDEXES);
  }
}

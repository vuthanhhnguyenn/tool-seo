import { BullModule } from '@nestjs/bullmq';
import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import type { Db } from 'mongodb';
import { WriterModule } from '../../core/writer/writer.module';
import { CatalogModule } from '../../core/catalog/catalog.module';
import { RESEARCH_QUEUE } from '../../core/jobs/queues';
import {
  KEYWORD_TOOL,
  SearchModule,
  VOLUME_STORE,
} from '../../core/search/search.module';
import type { VolumeStore } from '../../core/search/volume';
import { CatalogService } from '../../core/catalog/catalog.service';
import { AiCallService } from '../../core/llm/ai-call.service';
import { ensureIndexes } from '../../core/db/indexes';
import { MONGO } from '../../core/db/mongo.module';
import { ENV, type Env } from '../../core/config/env';
import { KEYWORD_INDEXES } from './db/collections';
import { CollectService } from './collect.service';
import { FilterService } from './filter.service';
import { GroupService } from './group.service';
import { MapService } from './map.service';
import { LocationService } from './location.service';
import { SuggestClient } from '../../core/search/suggest.client';
import { KeywordToolClient } from '../../core/search/keywordtool.client';
import { ResearchController } from './research.controller';
import { ResearchProcessor } from './research.processor';
import { ResearchRepo } from './research.repo';
import { ResearchService } from './research.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: RESEARCH_QUEUE }),
    CatalogModule,
    SearchModule,
    WriterModule,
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
        VOLUME_STORE,
        SuggestClient,
        KEYWORD_TOOL,
        ENV,
      ],
      useFactory: (
        r: ResearchRepo,
        catalog: CatalogService,
        ai: AiCallService,
        store: VolumeStore,
        suggest: SuggestClient,
        tool: KeywordToolClient | null,
        env: Env,
      ) =>
        new CollectService(
          r,
          catalog,
          ai,
          store,
          suggest,
          tool,
          env.SERPER_AUTOCOMPLETE_CREDIT_BUDGET,
        ),
    },
    GroupService,
    MapService,
    FilterService,
    LocationService,
    ResearchProcessor,
  ],
  exports: [ResearchService],
})
export class ResearchModule implements OnModuleInit {
  constructor(@Inject(MONGO) private readonly db: Db) {}

  async onModuleInit(): Promise<void> {
    await ensureIndexes(this.db, KEYWORD_INDEXES);
  }
}

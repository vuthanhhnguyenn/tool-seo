// Steps 8 and 9: Google data and competitor pages for one keyword. Not built yet.
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { CatalogModule } from '../../core/catalog/catalog.module';
import { COMPETITOR_QUEUE } from '../../core/jobs/queues';
import { SearchModule } from '../../core/search/search.module';

@Module({
  imports: [
    BullModule.registerQueue({ name: COMPETITOR_QUEUE }),
    CatalogModule,
    SearchModule,
  ],
})
export class CompetitorResearchModule {}

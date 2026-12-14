import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../core/config/env';
import { JobsModule } from '../../core/jobs/jobs.module';
import { BudgetService, WRITING_BUDGET_OPTIONS } from './budget.service';
import { BatchesController } from './batches.controller';
import { BatchesProcessor } from './batches.processor';
import { BatchesService } from './batches.service';

@Module({
  imports: [JobsModule],
  controllers: [BatchesController],
  providers: [
    BatchesService,
    BatchesProcessor,
    BudgetService,
    {
      provide: WRITING_BUDGET_OPTIONS,
      inject: [ENV],
      useFactory: (env: Env) => ({ liveCostsEnabled: env.WRITING_BATCH_LIVE_ENABLED }),
    },
  ],
})
export class BatchesModule {}

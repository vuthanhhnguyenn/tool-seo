import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type Redis from 'ioredis';
import { REDIS, RedisModule } from '../redis/redis.module';
import { DemoProcessor } from './demo.processor';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';
import {
  JOB_QUEUES,
  QUEUE_NAMES,
  WRITING_BATCH_QUEUE,
  WRITING_QUEUE,
  type JobQueues,
} from './queues';

@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [RedisModule],
      inject: [REDIS],
      useFactory: (redis: Redis) => ({ connection: redis }),
    }),
    ...QUEUE_NAMES.map((name) => BullModule.registerQueue({ name })),
    BullModule.registerQueue({ name: WRITING_QUEUE }),
  ],
  controllers: [JobsController],
  providers: [
    JobsService,
    DemoProcessor,
    {
      provide: JOB_QUEUES,
      inject: QUEUE_NAMES.map((name) => getQueueToken(name)),
      useFactory: (...queues: Queue[]): JobQueues =>
        Object.fromEntries(
          QUEUE_NAMES.map((name, index) => [name, queues[index]]),
        ) as unknown as JobQueues,
    },
    {
      provide: WRITING_BATCH_QUEUE,
      inject: [getQueueToken(WRITING_QUEUE)],
      useFactory: (queue: Queue) => queue,
    },
  ],
  exports: [WRITING_BATCH_QUEUE],
})
export class JobsModule {}

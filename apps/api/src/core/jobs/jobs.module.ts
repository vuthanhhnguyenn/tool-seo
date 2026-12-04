import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type Redis from 'ioredis';
import { REDIS, RedisModule } from '../redis/redis.module';
import { DemoProcessor } from './demo.processor';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';
import { JOB_QUEUES, QUEUE_NAMES, type JobQueues } from './queues';

@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [RedisModule],
      inject: [REDIS],
      useFactory: (redis: Redis) => ({ connection: redis }),
    }),
    ...QUEUE_NAMES.map((name) => BullModule.registerQueue({ name })),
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
  ],
})
export class JobsModule {}

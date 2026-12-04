import { Inject, Injectable } from '@nestjs/common';
import type { HealthResponse } from '@seo/shared';
import { sql } from 'drizzle-orm';
import type Redis from 'ioredis';
import { DB, type Db } from '../db/db.module';
import { REDIS } from '../redis/redis.module';

const REDIS_PING_TIMEOUT_MS = 1000;

@Injectable()
export class HealthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async check(): Promise<HealthResponse> {
    const [db, redis] = await Promise.all([this.checkDb(), this.checkRedis()]);

    return { status: 'ok', db, redis };
  }

  private async checkDb(): Promise<boolean> {
    try {
      await Promise.resolve(this.db.run(sql`select 1`));
      return true;
    } catch {
      return false;
    }
  }

  private async checkRedis(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      return await Promise.race([
        Promise.resolve()
          .then(() => this.redis.ping())
          .then(
            () => true,
            () => false,
          ),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), REDIS_PING_TIMEOUT_MS);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}

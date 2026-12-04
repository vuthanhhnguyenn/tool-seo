import {
  Global,
  Inject,
  Injectable,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import Redis from 'ioredis';
import { ENV, type Env } from '../config/env';

export const REDIS = 'REDIS';

@Injectable()
export class RedisClient extends Redis implements OnApplicationShutdown {
  constructor(@Inject(ENV) env: Env) {
    super(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });

    // Health checks surface connection problems; without this listener ioredis
    // emits an unhandled 'error' event on every reconnect attempt.
    this.on('error', () => undefined);
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.status === 'end') return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.quit(),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 1000);
        }),
      ]);
    } catch {
      // Connection failures during shutdown are expected when Redis is down.
    } finally {
      clearTimeout(timer);
      this.disconnect();
    }
  }
}

@Global()
@Module({
  providers: [{ provide: REDIS, useClass: RedisClient }],
  exports: [REDIS],
})
export class RedisModule {}

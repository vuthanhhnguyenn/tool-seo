import { Module } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { ENV, type Env } from '../config/env';
import { DB, type Db } from '../db/db.module';
import { serpCache } from '../db/schema';
import { GeekflareClient } from './geekflare.client';
import { type SerpStore, SerpService } from './serp.service';

export function dbSerpStore(db: Db): SerpStore {
  return {
    read: (key) =>
      db.select().from(serpCache).where(eq(serpCache.key, key)).get(),
    write: (key, entry) => {
      db.insert(serpCache)
        .values({ key, ...entry })
        .onConflictDoUpdate({ target: serpCache.key, set: entry })
        .run();
    },
  };
}

@Module({
  providers: [
    {
      provide: SerpService,
      inject: [ENV, DB],
      useFactory: (env: Env, db: Db) =>
        new SerpService(
          new GeekflareClient(env.GEEKFLARE_API_KEY),
          dbSerpStore(db),
        ),
    },
  ],
  exports: [SerpService],
})
export class SearchModule {}

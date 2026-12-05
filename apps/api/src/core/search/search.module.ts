import { Module } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { ENV, type Env } from '../config/env';
import { DB, type Db } from '../db/db.module';
import { serpCache, settings } from '../db/schema';
import { DataForSeoClient } from './dataforseo.client';
import type { VolumeStore } from './volume';
import { SuggestClient, type SuggestStore } from './suggest.client';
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

export const VOLUME_SOURCE = 'VOLUME_SOURCE';
export const VOLUME_STORE = 'VOLUME_STORE';
export const IDEAS_SOURCE = 'IDEAS_SOURCE';

/** One settings row per keyword, so a paid number survives its run. */
export function dbVolumeStore(db: Db): VolumeStore {
  const id = (keyword: string) => `volume:${keyword}`;
  return {
    read: (keyword) =>
      db
        .select()
        .from(settings)
        .where(eq(settings.key, id(keyword)))
        .get()?.value as ReturnType<VolumeStore['read']>,
    write: (keyword, value) => {
      db.insert(settings)
        .values({ key: id(keyword), value })
        .onConflictDoUpdate({ target: settings.key, set: { value } })
        .run();
    },
  };
}

/** Suggestions share the settings table, so they are not asked again for a week. */
export function dbSuggestStore(db: Db): SuggestStore {
  return {
    read: (key) =>
      db.select().from(settings).where(eq(settings.key, key)).get()
        ?.value as ReturnType<SuggestStore['read']>,
    write: (key, value) => {
      db.insert(settings)
        .values({ key, value })
        .onConflictDoUpdate({ target: settings.key, set: { value } })
        .run();
    },
  };
}

@Module({
  providers: [
    {
      provide: VOLUME_SOURCE,
      inject: [ENV],
      useFactory: (env: Env) =>
        new DataForSeoClient(env.DATAFORSEO_LOGIN, env.DATAFORSEO_PASSWORD),
    },
    { provide: VOLUME_STORE, inject: [DB], useFactory: dbVolumeStore },
    { provide: IDEAS_SOURCE, useExisting: VOLUME_SOURCE },
    {
      provide: SuggestClient,
      inject: [DB],
      useFactory: (db: Db) => new SuggestClient(dbSuggestStore(db)),
    },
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
  exports: [
    SuggestClient,
    SerpService,
    VOLUME_SOURCE,
    VOLUME_STORE,
    IDEAS_SOURCE,
  ],
})
export class SearchModule {}

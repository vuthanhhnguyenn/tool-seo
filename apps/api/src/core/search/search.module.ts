import { Module } from '@nestjs/common';
import type { Db } from 'mongodb';
import { ENV, type Env } from '../config/env';
import { CORE, type SerpCacheDoc, type SettingDoc } from '../db/collections';
import { MONGO } from '../db/mongo.module';
import type { VolumeStore } from './volume';
import { SuggestClient, type SuggestStore } from './suggest.client';
import { BrightDataClient } from './brightdata.client';
import { GeekflareClient } from './geekflare.client';
import { SerpChainClient } from './serp-chain.client';
import { SerperClient } from './serper.client';
import { KeywordToolClient } from './keywordtool.client';
import { SearchController } from './search.controller';
import { type SerpStore, SerpService } from './serp.service';

export function mongoSerpStore(db: Db): SerpStore {
  const cache = db.collection<SerpCacheDoc>(CORE.serpCache);
  return {
    read: async (key) => {
      const doc = await cache.findOne({ _id: key });
      return doc
        ? { results: doc.results, fetchedAt: doc.fetchedAt }
        : undefined;
    },
    write: async (key, entry) => {
      await cache.updateOne({ _id: key }, { $set: entry }, { upsert: true });
    },
  };
}

export const VOLUME_STORE = 'VOLUME_STORE';
export const KEYWORD_TOOL = 'KEYWORD_TOOL';

/** One settings document per keyword, so a volume survives its run. */
export function mongoVolumeStore(db: Db): VolumeStore {
  const settings = db.collection<SettingDoc>(CORE.settings);
  const id = (keyword: string) => `volume:${keyword}`;
  return {
    read: async (keyword) => {
      const doc = await settings.findOne({ _id: id(keyword) });
      return doc?.value as Awaited<ReturnType<VolumeStore['read']>>;
    },
    write: async (keyword, value) => {
      await settings.updateOne(
        { _id: id(keyword) },
        { $set: { value } },
        { upsert: true },
      );
    },
  };
}

/** Suggestions share the settings collection, so they are not asked again for a week. */
export function mongoSuggestStore(db: Db): SuggestStore {
  const settings = db.collection<SettingDoc>(CORE.settings);
  return {
    read: async (key) => {
      const doc = await settings.findOne({ _id: key });
      return doc?.value as Awaited<ReturnType<SuggestStore['read']>>;
    },
    write: async (key, value) => {
      await settings.updateOne(
        { _id: key },
        { $set: { value } },
        { upsert: true },
      );
    },
  };
}

@Module({
  controllers: [SearchController],
  providers: [
    { provide: VOLUME_STORE, inject: [MONGO], useFactory: mongoVolumeStore },
    {
      provide: KEYWORD_TOOL,
      inject: [ENV, MONGO],
      useFactory: (env: Env, db: Db) =>
        env.KEYWORDTOOL_MCP_URL
          ? new KeywordToolClient(
              env.KEYWORDTOOL_MCP_URL,
              // Same settings collection and entry shape as the suggestions.
              mongoSuggestStore(db) as never,
            )
          : null,
    },
    {
      provide: SuggestClient,
      inject: [ENV, MONGO],
      useFactory: (env: Env, db: Db) =>
        new SuggestClient(
          mongoSuggestStore(db),
          fetch,
          Date.now,
          env.SERPER_API_KEY,
        ),
    },
    {
      provide: SerpService,
      inject: [ENV, MONGO],
      useFactory: (env: Env, db: Db) =>
        new SerpService(
          new SerpChainClient([
            new SerperClient(env.SERPER_API_KEY),
            new BrightDataClient(env.BRIGHTDATA_API_KEY, env.BRIGHTDATA_ZONE),
            new GeekflareClient(env.GEEKFLARE_API_KEY),
          ]),
          mongoSerpStore(db),
        ),
    },
  ],
  exports: [SuggestClient, SerpService, VOLUME_STORE, KEYWORD_TOOL],
})
export class SearchModule {}

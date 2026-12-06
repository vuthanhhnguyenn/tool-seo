import {
  Global,
  Inject,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { MongoClient, type Db } from 'mongodb';
import { ENV, type Env } from '../config/env';
import { CORE_INDEXES } from './collections';
import { ensureIndexes } from './indexes';

export const MONGO = 'MONGO';
export const MONGO_CLIENT = 'MONGO_CLIENT';

@Global()
@Module({
  providers: [
    {
      provide: MONGO_CLIENT,
      inject: [ENV],
      useFactory: async (env: Env): Promise<MongoClient> => {
        const client = new MongoClient(env.MONGODB_URI);
        await client.connect();
        return client;
      },
    },
    {
      provide: MONGO,
      inject: [MONGO_CLIENT, ENV],
      useFactory: async (client: MongoClient, env: Env): Promise<Db> => {
        const db = client.db(env.MONGODB_DB);
        await ensureIndexes(db, CORE_INDEXES);
        return db;
      },
    },
  ],
  exports: [MONGO, MONGO_CLIENT],
})
export class MongoModule implements OnApplicationShutdown {
  constructor(@Inject(MONGO_CLIENT) private readonly client: MongoClient) {}

  async onApplicationShutdown(): Promise<void> {
    await this.client.close();
  }
}

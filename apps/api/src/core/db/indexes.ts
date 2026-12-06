import type { Db } from 'mongodb';

export type IndexSpec = {
  collection: string;
  key: Record<string, 1 | -1>;
  unique?: boolean;
};

/** Replaces the Drizzle migrations: indexes are created on every start. */
export async function ensureIndexes(db: Db, specs: IndexSpec[]): Promise<void> {
  for (const spec of specs)
    await db
      .collection(spec.collection)
      .createIndex(spec.key, spec.unique ? { unique: true } : {});
}

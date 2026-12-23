import type { Db } from 'mongodb';

type Doc = { _id: string; [key: string]: unknown };

/** The few MongoDB calls the permission and skill stores make, kept in memory. */
export function fakeDb(): Db {
  const collections = new Map<string, Map<string, Doc>>();
  const collection = (name: string) => {
    const docs = collections.get(name) ?? new Map<string, Doc>();
    collections.set(name, docs);
    return {
      findOne: ({ _id }: Doc) => Promise.resolve(docs.get(_id) ?? null),
      find: () => ({ toArray: () => Promise.resolve([...docs.values()]) }),
      replaceOne: ({ _id }: Doc, doc: Doc) =>
        Promise.resolve(docs.set(_id, doc)),
      deleteOne: ({ _id }: Doc) => Promise.resolve(docs.delete(_id)),
      /** `$set` of the whole `value` or of `value.name` paths only. */
      updateOne: (
        { _id }: Doc,
        { $set }: { $set: Record<string, unknown> },
      ) => {
        const doc = docs.get(_id) ?? { _id, value: {} };
        if ($set.value) doc.value = { ...$set.value };
        else
          for (const [path, value] of Object.entries($set))
            (doc.value as Record<string, unknown>)[
              path.slice('value.'.length)
            ] = value;
        return Promise.resolve(docs.set(_id, doc));
      },
    };
  };
  return { collection } as unknown as Db;
}

import { testMongo } from '../../core/db/testing';
import {
  ThreadStore,
  type StoredMessage,
  type ThreadDoc,
} from './thread.store';

const message = (id: string, at: string): StoredMessage => ({
  id,
  role: 'user',
  mode: 'ask',
  text: id,
  createdAt: at,
});
const thread = (id: string, at: string): ThreadDoc => ({
  _id: id,
  title: id,
  sessionId: null,
  article: null,
  createdAt: at,
  updatedAt: at,
  messages: [message('m1', at)],
});

it('stores threads, newest first, and the on/off switch', async () => {
  const mongo = await testMongo();
  try {
    const store = new ThreadStore(mongo.db);
    expect(await store.isActive()).toBe(false);
    await store.setActive(true);
    expect(await store.isActive()).toBe(true);

    await store.create(thread('a', '2026-01-01'));
    await store.create(thread('b', '2026-01-02'));
    await store.append('a', message('m2', '2026-01-03'), { sessionId: 's' });
    await store.append('gone', message('m2', '2026-01-03'));
    expect((await store.list()).map((t) => t.id)).toEqual(['a', 'b']);
    expect(await store.get('a')).toMatchObject({ sessionId: 's' });

    await store.removeMessage('a', 'm1');
    expect((await store.get('a'))?.messages.map((m) => m.id)).toEqual(['m2']);
    await store.delete('a');
    expect(await store.get('a')).toBeNull();
  } finally {
    await mongo.close();
  }
});

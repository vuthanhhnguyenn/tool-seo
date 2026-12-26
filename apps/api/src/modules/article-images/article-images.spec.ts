import type { Queue } from 'bullmq';
import type { Env } from '../../core/config/env';
import {
  ArticleImagesController,
  type ImageJobData,
} from './article-images.controller';

jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

type State = 'waiting' | 'active' | 'completed';

function setup(
  states: Record<string, State>,
  writer: Response | Error = new Response(null, { status: 204 }),
) {
  const removed: string[] = [];
  const job = (id: string) => ({
    id,
    data: {
      articleId: id === '9' ? 8 : 7,
      draftVersionId: 3,
      index: Number(id),
    },
    isCompleted: async () => states[id] === 'completed',
    isFailed: async () => false,
    remove: async () => {
      if (states[id] === 'active') throw new Error('locked');
      removed.push(id);
    },
  });
  const queue = {
    getJob: async (id: string) => (states[id] ? job(id) : undefined),
    getJobs: async () => Object.keys(states).map(job),
  } as unknown as Queue<ImageJobData>;
  const fetched = jest.spyOn(global, 'fetch').mockImplementation(async () => {
    if (writer instanceof Error) throw writer;
    return writer;
  });
  const env = { WRITER_URL: 'http://writer', API_KEY: 'k' } as Env;
  return {
    controller: new ArticleImagesController(queue, env),
    removed,
    fetched,
  };
}

describe('article image jobs', () => {
  afterEach(() => jest.restoreAllMocks());

  it('lists the pictures of this article still being made', async () => {
    const { controller } = setup({ 1: 'active', 2: 'waiting', 9: 'waiting' });
    expect(await controller.running(7)).toEqual([
      { jobId: '1', index: 1 },
      { jobId: '2', index: 2 },
    ]);
  });

  it('takes out waiting jobs and has the Writer drop the one being drawn', async () => {
    const { controller, removed, fetched } = setup({
      1: 'active',
      2: 'waiting',
      3: 'completed',
    });
    await controller.cancel({ jobIds: ['1', '2', '3', '4'] });
    expect(removed).toEqual(['2']);
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([
      'http://writer/images/requests/1/cancel',
      'http://writer/images/requests/2/cancel',
    ]);
  });

  it('says so when the Writer could not be told', async () => {
    const { controller, removed } = setup({ 2: 'waiting' }, new Error('down'));
    await expect(controller.cancel({ jobIds: ['2'] })).rejects.toThrow(
      'Chưa hủy được',
    );
    expect(removed).toEqual([]);
  });

  it.each([[undefined], [[]], [[1]]])('refuses %p', async (jobIds) => {
    await expect(setup({}).controller.cancel({ jobIds })).rejects.toThrow(
      'không hợp lệ',
    );
  });
});

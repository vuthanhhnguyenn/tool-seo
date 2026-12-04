import { JobsService } from './jobs.service';

type FakeJobOptions = {
  id?: string;
  name?: string;
  state?: string;
  progress?: unknown;
  returnvalue?: unknown;
  failedReason?: string;
};

type FakeJob = {
  id: string;
  name: string;
  progress: unknown;
  returnvalue: unknown;
  failedReason?: string;
  getState: () => Promise<string>;
};

type FakeQueue = {
  getJob: (id: string) => Promise<FakeJob | undefined>;
};

const fakeJob = (options: FakeJobOptions = {}): FakeJob => {
  const {
    id = 'j1',
    name = 'demo',
    state = 'waiting',
    progress = 0,
    returnvalue,
    failedReason,
  } = options;

  return {
    id,
    name,
    progress,
    returnvalue,
    failedReason,
    getState: () => Promise.resolve(state),
  };
};

const queue = (job: FakeJob | undefined): FakeQueue => ({
  getJob: (id: string) => Promise.resolve(job?.id === id ? job : undefined),
});

const svc = (queues: Record<string, FakeQueue>) =>
  new JobsService({
    catalog: queue(undefined),
    research: queue(undefined),
    competitor: queue(undefined),
    ...queues,
  } as never);

describe('JobsService', () => {
  it('returns null for unknown id', async () =>
    expect(await svc({ demo: queue(undefined) }).getStatus('nope')).toBeNull());

  it('maps an active job', async () => {
    const s = await svc({
      demo: queue(fakeJob({ state: 'active', progress: 40 })),
    }).getStatus('j1');

    expect(s).toMatchObject({
      id: 'j1',
      name: 'demo',
      state: 'active',
      progress: 40,
    });
  });

  it('maps a failed job with error', async () => {
    const s = await svc({
      demo: queue(
        fakeJob({ state: 'failed', progress: 30, failedReason: 'boom' }),
      ),
    }).getStatus('j1');

    expect(s).toMatchObject({ state: 'failed', error: 'boom' });
  });

  it('maps unexpected state to unknown and non-number progress to 0', async () => {
    const s = await svc({
      demo: queue(fakeJob({ state: 'waiting-children', progress: { a: 1 } })),
    }).getStatus('j1');

    expect(s).toMatchObject({ state: 'unknown', progress: 0 });
  });
});

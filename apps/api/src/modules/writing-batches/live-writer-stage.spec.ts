import { requestLiveStage } from './live-writer-stage';

const writer = 'http://127.0.0.1:4100';
const payload = { jobId: 'work-1', attempt: 2, leaseToken: 'writing-lease' };
const staged = { status: 'staged', outputId: 'output-1', usage: { inputTokens: 100 } };

afterEach(() => jest.restoreAllMocks());

it('reads a durable attempt after a disconnected POST without dispatching again', async () => {
  const fetcher = jest.spyOn(globalThis, 'fetch')
    .mockRejectedValueOnce(new TypeError('connection closed after sending'))
    .mockResolvedValueOnce(Response.json(staged));
  await expect(requestLiveStage(writer, 'internal-key', payload, 10_000)).resolves.toEqual({ status: 200, body: staged });
  expect(fetcher.mock.calls).toHaveLength(2);
  expect(fetcher.mock.calls[0]?.[1]?.method).toBe('POST');
  expect(fetcher.mock.calls[1]).toEqual([
    `${writer}/internal/writing/jobs/work-1/attempts/2`,
    expect.objectContaining({ method: 'GET', headers: { 'x-internal-key': 'internal-key', 'x-writing-lease': 'writing-lease' } }),
  ]);
});

it('returns only explicit preflight rejections as unsent', async () => {
  const body = { code: 'JOB_NOT_DISPATCHED', message: 'input too large' };
  const fetcher = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(body, { status: 422 }));
  await expect(requestLiveStage(writer, 'internal-key', payload, 10_000)).resolves.toEqual({ status: 422, body });
  expect(fetcher.mock.calls).toHaveLength(1);
});

it('does not retry a rate-limited stage request', async () => {
  const body = { code: 'RATE_LIMITED' };
  const fetcher = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(body, { status: 429 }));
  await expect(requestLiveStage(writer, 'internal-key', payload, 10_000)).resolves.toEqual({ status: 429, body });
  expect(fetcher.mock.calls.map((call) => call[1]?.method)).toEqual(['POST', 'GET']);
});

it('keeps the ambiguous result when the original attempt is still unknown', async () => {
  const body = { code: 'JOB_USAGE_UNKNOWN' };
  const fetcher = jest.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(body, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ code: 'JOB_ATTEMPT_NOT_FOUND' }, { status: 404 }));
  await expect(requestLiveStage(writer, 'internal-key', payload, 10_000)).resolves.toEqual({ status: 409, body });
  expect(fetcher.mock.calls.map((call) => call[1]?.method)).toEqual(['POST', 'GET']);
});

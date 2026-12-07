import { BadGatewayException } from '@nestjs/common';
import type { Env } from '../../core/config/env';
import { HandoffClient } from './handoff.client';

describe('HandoffClient', () => {
  const env = {
    PORT: 4000,
    API_KEY: 'secret-key',
  } as Env;

  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('returns parsed ClusterHandoff when response is valid', async () => {
    const payload = {
      clusterId: 7,
      name: 'Màng PE quấn pallet',
      intent: 'commercial',
      focusKeyword: 'màng pe quấn pallet',
      secondaryKeywords: ['màng pe công nghiệp'],
    };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue(payload),
    });

    const client = new HandoffClient(env);
    const result = await client.get(7);

    expect(result).toEqual(payload);
    expect(global.fetch).toHaveBeenCalledWith(
      'http://127.0.0.1:4000/research/clusters/7/handoff',
      expect.objectContaining({
        headers: { 'x-api-key': 'secret-key' },
      }),
    );
  });

  it('sends a JWT when login is enabled', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: jest.fn().mockResolvedValue({ message: 'x' }),
    });
    const client = new HandoffClient({
      ...env,
      AUTH_ENABLED: true,
      AUTH_SECRET: 'a-test-secret-of-at-least-32-characters',
    });
    await client.get(7).catch(() => undefined);

    const init = (global.fetch as jest.Mock).mock.calls[0][1] as {
      headers: Record<string, string>;
    };
    expect(init.headers.Authorization).toMatch(/^Bearer .+/);
  });

  it('throws BadGatewayException when fetch rejects', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const client = new HandoffClient(env);

    await expect(client.get(7)).rejects.toThrow(BadGatewayException);
  });

  it('propagates backend error message on non-OK response', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: jest.fn().mockResolvedValue({ message: 'Không tìm thấy cluster' }),
    });

    const client = new HandoffClient(env);
    await expect(client.get(7)).rejects.toThrow('Không tìm thấy cluster');
  });

  it('falls back to HTTP status message when error body is not JSON', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: jest.fn().mockRejectedValue(new Error('invalid json')),
    });

    const client = new HandoffClient(env);
    await expect(client.get(7)).rejects.toThrow('Handoff trả về HTTP 503');
  });

  it('throws when payload fails ClusterHandoffSchema', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({ clusterId: 'bad' }),
    });

    const client = new HandoffClient(env);
    await expect(client.get(7)).rejects.toThrow(
      'Handoff không hợp lệ theo ClusterHandoffSchema',
    );
  });

  it('throws when clusterId in payload does not match requested id', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({
        clusterId: 99,
        name: 'Khác',
        intent: 'commercial',
        focusKeyword: 'màng pe',
        secondaryKeywords: [],
      }),
    });

    const client = new HandoffClient(env);
    await expect(client.get(7)).rejects.toThrow(
      'Handoff trả về clusterId không khớp yêu cầu',
    );
  });
});

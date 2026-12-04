import { DataForSeoClient } from './dataforseo.client';

const reply = (body: unknown, status = 200) =>
  jest.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('DataForSeoClient', () => {
  it('asks Google Ads volume for Vietnam and reads the answer', async () => {
    const fetchImpl = reply({
      status_code: 20000,
      cost: 0.09,
      tasks: [
        {
          status_code: 20000,
          result: [
            { keyword: 'hộp carton', search_volume: 5400 },
            { keyword: 'hộp lạ', search_volume: null },
          ],
        },
      ],
    });
    const r = await new DataForSeoClient('a', 'b', fetchImpl).volumes([
      'hộp carton',
      'hộp lạ',
    ]);
    expect(r.cost).toBe(0.09);
    expect([...r.volumes]).toEqual([
      ['hộp carton', 5400],
      ['hộp lạ', null],
    ]);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('keywords_data/google_ads/search_volume/live');
    expect(JSON.parse(init.body as string)).toEqual([
      {
        keywords: ['hộp carton', 'hộp lạ'],
        location_code: 2704,
        language_code: 'vi',
      },
    ]);
  });

  it('explains an unverified account without repeating credentials', async () => {
    const client = new DataForSeoClient(
      'user',
      'secret',
      reply({ status_code: 40104, status_message: 'verify' }, 403),
    );
    await expect(client.volumes(['a'])).rejects.toThrow('chưa được xác minh');
    await expect(client.volumes(['a'])).rejects.not.toThrow('secret');
  });

  it('fails when the task inside a successful answer failed', async () => {
    const client = new DataForSeoClient(
      'a',
      'b',
      reply({
        status_code: 20000,
        tasks: [{ status_code: 40501, status_message: 'Invalid Field' }],
      }),
    );
    await expect(client.volumes(['a'])).rejects.toThrow('Invalid Field');
  });

  it('does not call without credentials', async () => {
    const fetchImpl = reply({});
    await expect(
      new DataForSeoClient('', '', fetchImpl).volumes(['a']),
    ).rejects.toThrow('DATAFORSEO');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('DataForSeoClient.ideas', () => {
  it('asks keyword ideas for Vietnam sorted by volume', async () => {
    const fetchImpl = reply({
      status_code: 20000,
      cost: 0.075,
      tasks: [
        {
          status_code: 20000,
          result: [{ keyword: 'thùng carton', search_volume: 2400 }],
        },
      ],
    });
    const r = await new DataForSeoClient('a', 'b', fetchImpl).ideas([
      'thùng carton',
    ]);
    expect(r).toEqual({
      cost: 0.075,
      ideas: [{ keyword: 'thùng carton', volume: 2400 }],
    });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('keywords_for_keywords/live');
    expect(JSON.parse(init.body as string)[0]).toMatchObject({
      keywords: ['thùng carton'],
      location_code: 2704,
      language_code: 'vi',
      sort_by: 'search_volume',
    });
  });
});

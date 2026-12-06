import { BadRequestException } from '@nestjs/common';
import { loadEnv } from '../../core/config/env';
import { testMongo } from '../../core/db/testing';
import { CompetitorRepo } from './competitor.repo';
import {
  DomainKeywordsService,
  normalizeCompetitorDomain,
} from './domain-keywords.service';

const response = {
  status_code: 20000,
  status_message: 'Ok.',
  tasks: [
    {
      status_code: 20000,
      status_message: 'Ok.',
      result: [
        {
          items: [
            {
              keyword_data: {
                keyword: 'màng pe',
                keyword_info: { search_volume: 590 },
              },
              ranked_serp_element: {
                serp_item: {
                  type: 'organic',
                  rank_group: 3,
                  rank_absolute: 3,
                  url: 'https://example.com/products/pe',
                  title: 'Màng PE',
                },
              },
            },
          ],
        },
      ],
    },
  ],
};

const env = loadEnv({
  API_KEY: 'a'.repeat(32),
  DATAFORSEO_LOGIN: 'test-login',
  DATAFORSEO_PASSWORD: 'test-password',
  MONGODB_URI: 'mongodb://test',
});

function createDomainRun(repo: CompetitorRepo) {
  return repo.createRun({
    clusterId: null,
    researchMode: 'domain',
    clusterName: 'example.com',
    intent: null,
    focusKeyword: 'example.com',
    secondaryKeywords: [],
    status: 'domain_loading',
    selectedUrls: [],
    startedBy: 'test',
  });
}

describe('DomainKeywordsService', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeEach(async () => {
    mongo = await testMongo();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await mongo.close();
  });

  it('normalizes domain input to a hostname without www or paths', () => {
    expect(
      normalizeCompetitorDomain('https://www.Example.com/products?q=pe'),
    ).toBe('example.com');
    expect(() => normalizeCompetitorDomain('127.0.0.1')).toThrow(
      BadRequestException,
    );
    expect(() => normalizeCompetitorDomain('https://user@example.com')).toThrow(
      BadRequestException,
    );
  });

  it('requests Google organic ranked keywords and persists source and ranks', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(response), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await createDomainRun(repo);
    const service = new DomainKeywordsService(env, repo);

    await service.analyzeRun(run.id);

    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe(
      'https://api.dataforseo.com/v3/dataforseo_labs/google/ranked_keywords/live',
    );
    expect(options?.headers).toMatchObject({
      Authorization: `Basic ${Buffer.from('test-login:test-password').toString('base64')}`,
    });
    expect(JSON.parse(String(options?.body))).toEqual([
      {
        target: 'example.com',
        location_name: 'Vietnam',
        language_name: 'Vietnamese',
        item_types: ['organic'],
        limit: 100,
      },
    ]);
    expect(await repo.domainKeywords(run.id)).toMatchObject([
      {
        keyword: 'màng pe',
        rankGroup: 3,
        rankAbsolute: 3,
        searchVolume: 590,
        url: 'https://example.com/products/pe',
        provider: 'dataforseo',
        locationName: 'Vietnam',
        languageName: 'Vietnamese',
      },
    ]);
    expect((await repo.run(run.id))?.status).toBe('done');
  });

  it('does not store results when the provider payload fails schema validation', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status_code: 20000, tasks: [] }), {
        status: 200,
      }),
    );
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await createDomainRun(repo);
    const service = new DomainKeywordsService(env, repo);

    await expect(service.analyzeRun(run.id)).rejects.toThrow(
      'Phản hồi Ranked Keywords không đúng định dạng',
    );
    expect(await repo.domainKeywords(run.id)).toHaveLength(0);
  });

  it('requires credentials before making a paid provider request', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await createDomainRun(repo);
    const service = new DomainKeywordsService(
      loadEnv({ API_KEY: 'a'.repeat(32), MONGODB_URI: 'mongodb://test' }),
      repo,
    );

    await expect(service.analyzeRun(run.id)).rejects.toThrow(
      'Chưa cấu hình DATAFORSEO_LOGIN và DATAFORSEO_PASSWORD',
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});

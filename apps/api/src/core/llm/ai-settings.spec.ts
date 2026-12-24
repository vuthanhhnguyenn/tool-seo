import type { ExecutionContext } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Db } from 'mongodb';
import { AdminGuard } from '../auth/admin.guard';
import { loadEnv } from '../config/env';
import { AiModelsController } from './ai-models.controller';
import { AiSettingsService } from './ai-settings.service';
import { normalizeBaseUrl } from './base-url';
import { LlmError, type LlmRequest, type ProviderConfig } from './llm.type';
import { OpenAiCompatProvider } from './openai-compat.provider';
import { OwnerModel } from './owner-model';
import { RoutedProvider } from './routed-provider';
import {
  runModels,
  runModelsForJob,
  runModelsMiddleware,
  withRunModels,
} from './run-models';
import { open, seal } from './secret-box';

type Doc = Record<string, unknown>;

/** The two calls the service makes on one document. */
function fakeDb() {
  const state: { doc: Doc | null } = { doc: null };
  const at = (path: string[]) => {
    let node = (state.doc ??= {});
    for (const part of path) node = (node[part] ??= {}) as Doc;
    return node;
  };
  const collection = {
    findOne: () => Promise.resolve(structuredClone(state.doc)),
    updateOne: (_filter: unknown, change: { $set?: Doc; $unset?: Doc }) => {
      for (const [key, value] of Object.entries(change.$set ?? {})) {
        const path = key.split('.');
        at(path.slice(0, -1))[path.at(-1)!] = value;
      }
      for (const key of Object.keys(change.$unset ?? {})) {
        const path = key.split('.');
        delete at(path.slice(0, -1))[path.at(-1)!];
      }
      return Promise.resolve();
    },
  };
  return { state, db: { collection: () => collection } as unknown as Db };
}

const setup = (vars: Record<string, string> = {}) => {
  const env = loadEnv({
    API_KEY: 'k'.repeat(32),
    MONGODB_URI: 'mongodb://test',
    OPENCODE_API_KEY: 'env-opencode-key',
    ...vars,
  });
  const { state, db } = fakeDb();
  return { env, state, service: new AiSettingsService(env, db) };
};
const KEY = 'sk-moi-1234567890';
const added = async (service: AiSettingsService, name = 'Cổng Đẹp') => {
  const dto = await service.create(
    {
      name,
      kind: 'anthropic',
      baseUrl: 'https://ai.test/v1',
      apiKey: KEY,
      models: ['m1', 'm2'],
    },
    'a@hupuna.vn',
  );
  return dto.providers.at(-1)!;
};
const request: LlmRequest = {
  task: 'competitor_reference_outline',
  tier: 'lite',
  system: '',
  prompt: '',
  schemaName: 's',
  jsonSchema: {},
  temperature: 0,
  maxOutputTokens: 10,
};

describe('normalizeBaseUrl', () => {
  it.each([
    ['openai', 'https://gpt.test', 'https://gpt.test/v1'],
    ['openai', 'https://gpt.test/v1/', 'https://gpt.test/v1'],
    ['openai', 'https://x.test/a/v2/chat/completions', 'https://x.test/a/v2'],
    ['anthropic', 'https://hh.test/v1/messages', 'https://hh.test'],
    ['anthropic', 'https://hh.test/zen/go', 'https://hh.test/zen/go'],
  ] as const)('%s %s', (kind, given, expected) => {
    expect(normalizeBaseUrl(kind, given)).toBe(expected);
  });
});

describe('secret box', () => {
  it('opens only with the same secret and rejects a changed text', () => {
    const sealed = seal(KEY, 'a');
    expect(sealed).not.toContain(KEY);
    expect(open(sealed, 'a')).toBe(KEY);
    expect(open(sealed, 'b')).toBeNull();
    expect(open(sealed.slice(0, -6) + 'AAAAAA', 'a')).toBeNull();
  });
});

describe('AiSettingsService', () => {
  it('uses the environment while nothing is saved', async () => {
    const { service } = setup();
    const configs = await service.configsForTask('kw-filter');
    expect(configs.map((c) => c.name)).toEqual(['opencode']);
    expect(configs[0].models.lite).toBe('deepseek-v4.1-flash');
  });

  it('never stores or returns a key in plain text', async () => {
    const { service, state } = setup();
    const provider = await added(service);
    expect(provider).toMatchObject({
      name: 'Cổng Đẹp',
      baseUrl: 'https://ai.test',
      keyHint: '7890',
      keySource: 'saved',
    });
    expect(provider.id).toMatch(/^cong-dep-[0-9a-f]{6}$/);
    expect(JSON.stringify(state.doc)).not.toContain(KEY);
    const dto = JSON.stringify(await service.get());
    expect(dto).not.toContain(KEY);
    expect(dto).not.toContain('env-opencode-key');
  });

  it('prefers the models of the step, then the default ones', async () => {
    const { service } = setup();
    const { id } = await added(service);
    await service.setRoute('default', [{ providerId: id, model: 'm2' }]);
    await service.setRoute('competitor-outline', [
      { providerId: 'opencode', model: 'x' },
      { providerId: id, model: 'm1' },
    ]);
    const models = async (task: string) =>
      (await service.configsForTask(task)).map((c) => c.models.plan);
    expect(await models('competitor_reference_outline')).toEqual(['x', 'm1']);
    expect(await models('kw-filter')).toEqual(['m2']);
    // The comparison keeps every provider unless it has models of its own.
    expect(await models('competitor_candidate_review')).toHaveLength(2);
  });

  it('names two models of one provider apart, so each has a vote', async () => {
    const { service } = setup();
    const { id } = await added(service);
    await service.setRoute('competitor-review', [
      { providerId: id, model: 'm1' },
      { providerId: id, model: 'm2' },
      { providerId: 'opencode', model: 'x' },
    ]);
    const configs = await service.configsForTask('competitor_candidate_review');
    expect(configs.map((c) => c.name)).toEqual([
      `${id}:m1`,
      `${id}:m2`,
      'opencode',
    ]);
  });

  it('skips a provider that is turned off', async () => {
    const { service } = setup();
    await service.update('opencode', { enabled: false }, 'a');
    expect(await service.configsForTask('kw-filter')).toEqual([]);
  });

  it('asks for the key again when the address moves to another server', async () => {
    const { service } = setup();
    const { id } = await added(service);
    await expect(
      service.update(id, { baseUrl: 'https://la.test' }, 'a'),
    ).rejects.toThrow('nhập lại API key');
    await service.update(id, { baseUrl: 'https://ai.test/khac' }, 'a');
    await service.update(
      id,
      { baseUrl: 'https://la.test', apiKey: 'khoa-khac' },
      'a',
    );
  });

  it('writer steps take one model, also with a key set on the server', async () => {
    const { service } = setup({ CLAUDE_API: 'env-claude-key' });
    const { id } = await added(service);
    const set = (...ids: string[]) =>
      service.setRoute(
        'writer-writing',
        ids.map((providerId, i) => ({ providerId, model: `m${i}` })),
      );
    await expect(set(id, id)).rejects.toThrow('một model');
    await set(id);
    const dto = await set('claude');
    expect(dto.routes['writer-writing']).toEqual([
      { providerId: 'claude', model: 'm0' },
    ]);
  });

  it('removing a provider removes it from the steps', async () => {
    const { service } = setup();
    const { id } = await added(service);
    await service.setRoute('judge', [{ providerId: id, model: 'm1' }]);
    const dto = await service.remove(id);
    expect(dto.providers.some((p) => p.id === id)).toBe(false);
    expect(dto.routes.judge).toEqual([]);
  });

  it('flags a saved key it can no longer read instead of using another one', async () => {
    const { service, state, env } = setup();
    await service.update('opencode', { apiKey: KEY }, 'a');
    env.API_KEY = 'z'.repeat(32);
    const later = new AiSettingsService(env, {
      collection: () => ({ findOne: () => Promise.resolve(state.doc) }),
    } as unknown as Db);
    const provider = (await later.get()).providers[0];
    expect(provider).toMatchObject({ keyBroken: true, hasKey: false });
  });

  it('lists models and never puts the provider answer in the error', async () => {
    const { service } = setup();
    const { id } = await added(service);
    const answers = [
      Response.json({ data: [{ id: 'models/b' }, { id: 'a' }, null] }),
      new Response('<!doctype html>'),
    ];
    const urls: string[] = [];
    service.fetchImpl = ((url: string) => {
      urls.push(url);
      return Promise.resolve(answers.shift()!);
    }) as unknown as typeof fetch;
    expect(await service.listModels(id)).toEqual(['a', 'b']);
    expect(urls[0]).toBe('https://ai.test/v1/models?limit=1000');
    await expect(service.listModels(id)).rejects.toThrow('gõ tên model');
  });
});

describe('RoutedProvider', () => {
  it('goes on to the next model when a server answers with a web page', async () => {
    const { service } = setup();
    const { id } = await added(service);
    await service.setRoute('competitor-outline', [
      { providerId: 'opencode', model: 'x' },
      { providerId: id, model: 'm1' },
    ]);
    service.providerFactory = (cfg: ProviderConfig) =>
      cfg.name === 'opencode'
        ? new OpenAiCompatProvider(cfg, () =>
            Promise.resolve(new Response('<!doctype html>')),
          )
        : { generate: () => Promise.resolve({ text: '{}', model: cfg.name }) };
    const answer = await new RoutedProvider(service, new OwnerModel()).generate(
      request,
    );
    expect(answer.model).toBe(id);
  });

  it('says what to do when nothing is configured', async () => {
    const { service } = setup({ OPENCODE_API_KEY: '' });
    await expect(
      new RoutedProvider(service, new OwnerModel()).generate(request),
    ).rejects.toThrow(LlmError);
  });
});

describe('models picked for one run', () => {
  const header = (value: unknown) => encodeURIComponent(JSON.stringify(value));
  const through = async (raw: string | undefined, run: () => unknown) => {
    let result: unknown;
    let status = 200;
    const res = {
      status: (code: number) => ((status = code), { json: () => undefined }),
    };
    runModelsMiddleware(
      { headers: { 'x-ai-models': raw } } as unknown as Request,
      res as unknown as Response,
      () => (result = run()),
    );
    return { status, result: await result };
  };

  it('win over the admin page for that run only', async () => {
    const { service } = setup();
    const { id } = await added(service);
    await service.setRoute('kw-filter', [{ providerId: id, model: 'm1' }]);
    const models = () =>
      service
        .configsForTask('kw-filter')
        .then((configs) => configs.map((c) => c.models.lite));
    const picked = header({ models: [{ providerId: 'opencode', model: 'x' }] });
    expect((await through(picked, models)).result).toEqual(['x']);
    expect((await through(undefined, models)).result).toEqual(['m1']);
  });

  it('one picked model does not shrink the comparison', async () => {
    const { service } = setup();
    const { id } = await added(service);
    const names = () =>
      service
        .configsForTask('competitor_candidate_review')
        .then((configs) => configs.map((c) => c.name));
    const models = [{ providerId: id, model: 'm1' }];
    expect((await through(header({ models }), names)).result).toEqual([
      'opencode',
      id,
    ]);
    expect(
      (await through(header({ models, reviewModels: models }), names)).result,
    ).toEqual([id]);
  });

  it('travel with a job and reach its worker', async () => {
    const picked = { models: [{ providerId: 'opencode', model: 'x' }] };
    const { result } = await through(header(picked), runModelsForJob);
    expect(result).toEqual({ aiModels: picked });
    expect(withRunModels(picked, runModels)).toEqual(picked);
    expect(runModelsForJob()).toEqual({});
  });

  it.each(['%', 'abc', header({ models: [{ providerId: 'A B' }] })])(
    'refuses a malformed header %s',
    async (raw) => {
      const answer = await through(raw, () => 'chạy');
      expect(answer).toEqual({ status: 400, result: undefined });
    },
  );
});

describe('AiModelsController', () => {
  it('shows names to everyone and keys only to the writer', async () => {
    const { service, env } = setup();
    await added(service);
    const controller = new AiModelsController(service, env);
    expect(JSON.stringify(await controller.options())).not.toMatch(
      /apiKey|baseUrl|sk-moi/,
    );
    expect(() => controller.internal(undefined)).toThrow('nội bộ');
    expect((await controller.internal(env.API_KEY)).at(-1)?.apiKey).toBe(KEY);
  });
});

describe('AdminGuard', () => {
  const ctx = (password?: string) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ headers: { 'x-admin-password': password } }),
      }),
    }) as unknown as ExecutionContext;

  it('stays locked without ADMIN_PASSWORD', () => {
    expect(() => new AdminGuard(setup().env).canActivate(ctx(''))).toThrow(
      'đang khóa',
    );
  });

  it('checks the password and slows down guessing', () => {
    const password = 'mật khẩu dài';
    const guard = new AdminGuard(setup({ ADMIN_PASSWORD: password }).env);
    expect(guard.canActivate(ctx(encodeURIComponent(password)))).toBe(true);
    for (let i = 0; i < 10; i++)
      expect(() => guard.canActivate(ctx('%E0%A4%A'))).toThrow('không đúng');
    expect(() => guard.canActivate(ctx(encodeURIComponent(password)))).toThrow(
      'quá nhiều',
    );
  });
});

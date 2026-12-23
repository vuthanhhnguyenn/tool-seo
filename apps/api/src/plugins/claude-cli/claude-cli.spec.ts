import { type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { ClaudeStatus, ClaudeThread } from '@seo/shared';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types';
import { ApiKeyGuard } from '../../core/auth/api-key.guard';
import { CatalogService } from '../../core/catalog/catalog.service';
import { ENV, loadEnv } from '../../core/config/env';
import { ClaudeCliController } from './claude-cli.controller';
import { ClaudeCliRunner } from './claude-cli.runner';
import { ClaudeCliService } from './claude-cli.service';
import { MemoryThreadStore } from './testing/memory-thread.store';
import { ThreadStore } from './thread.store';

const KEY = 'k'.repeat(32);
const PASSWORD = 'mật khẩu của chủ';
const FAKE = resolve(__dirname, 'testing/fake-claude.mjs');
const catalog = {
  company: () => ({
    brand: 'Hupuna',
    contact: '',
    deliveryAreas: [],
    competitors: [],
  }),
  products: () => [
    {
      id: 1,
      name: 'Màng PE 17 micron',
      url: 'https://hupuna.com/mang-pe-17',
      groupIds: [],
      attributes: [{ name: 'Độ dày', values: ['17 micron'] }],
      description: 'Cuộn quấn tay',
      price: '95000',
    },
  ],
  linkTargets: () => [
    {
      id: 'p1',
      title: 'Màng PE 17 micron',
      url: 'https://hupuna.com/mang-pe-17',
      kind: 'product',
    },
  ],
};

// The fake program is a script with a shebang, which Windows cannot start directly.
(process.platform === 'win32' ? describe.skip : describe)(
  'claude-cli plugin',
  () => {
    let app: INestApplication<App>;
    let home: string;
    let password: string;
    const before = { ...process.env };

    async function start(env: Record<string, string> = {}) {
      const module = await Test.createTestingModule({
        controllers: [ClaudeCliController],
        providers: [
          ClaudeCliService,
          ClaudeCliRunner,
          { provide: ThreadStore, useClass: MemoryThreadStore },
          { provide: CatalogService, useValue: catalog },
          {
            provide: ENV,
            useValue: loadEnv({
              API_KEY: KEY,
              MONGODB_URI: 'mongodb://test',
              CLAUDE_CLI_PASSWORD: PASSWORD,
              CLAUDE_CLI_PATH: FAKE,
              ...env,
            }),
          },
          { provide: APP_GUARD, useClass: ApiKeyGuard },
        ],
      }).compile();
      app = module.createNestApplication();
      await app.init();
    }

    const call = (method: 'get' | 'post' | 'put' | 'delete', path: string) =>
      request(app.getHttpServer())
        [method](`/claude-cli/${path}`)
        .set('x-api-key', KEY)
        .set('x-admin-password', encodeURIComponent(password));
    const signIn = (method: string) =>
      writeFileSync(join(home, 'method'), method);
    const lastRun = () =>
      JSON.parse(readFileSync(join(home, 'last-run.json'), 'utf8')) as {
        args: string[];
        prompt: string;
        env: string[];
      };
    const ask = (body: object) =>
      call('post', 'messages').send({ mode: 'ask', ...body });
    /** Follows the stream to the end, then loads the saved thread. */
    async function answer(id: string) {
      const stream = await call('get', `threads/${id}/stream`);
      const thread = (await call('get', `threads/${id}`)).body as ClaudeThread;
      return { stream: stream.text, thread, last: thread.messages.at(-1)! };
    }
    const idOf = (response: request.Response) =>
      (response.body as { threadId: string }).threadId;

    beforeEach(async () => {
      home = mkdtempSync(join(tmpdir(), 'claude-cli-'));
      process.env.CLAUDE_CONFIG_DIR = home;
      process.env.ANTHROPIC_API_KEY = 'sk-must-not-leak';
      delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
      process.env.MONGODB_URI = 'mongodb://must-not-leak';
      password = PASSWORD;
      signIn('claude.ai');
      await start();
      await call('put', 'active').send({ active: true }).expect(200);
    });
    afterEach(async () => {
      await app.close();
      process.env = { ...before };
      rmSync(home, { recursive: true, force: true });
    });

    it('locks every route without the password of the owner', async () => {
      password = 'sai';
      for (const [method, path] of [
        ['get', 'status'],
        ['put', 'active'],
        ['get', 'threads'],
        ['post', 'messages'],
        ['get', 'threads/00000000-0000-4000-8000-000000000000/stream'],
      ] as const)
        await call(method, path).expect(403);
      await request(app.getHttpServer()).get('/claude-cli/status').expect(401);
    });

    it('stays locked when no password is configured', async () => {
      await app.close();
      await start({ CLAUDE_CLI_PASSWORD: '', ADMIN_PASSWORD: PASSWORD });
      const response = await call('get', 'status').expect(403);
      expect(response.body).toMatchObject({
        code: 'CLAUDE_CLI_NOT_CONFIGURED',
      });
    });

    it('reports the program and the account', async () => {
      const read = async () =>
        (await call('get', 'status?fresh=1').expect(200)).body as ClaudeStatus;
      expect(await read()).toEqual({
        active: true,
        installed: true,
        version: '2.1.357',
        signedIn: true,
        method: 'login',
        account: 'chu@example.com',
        plan: 'max',
        problem: null,
      });
      signIn('none');
      expect(await read()).toMatchObject({ signedIn: false, account: null });
      signIn('api_key');
      const withKey = await read();
      expect(withKey.signedIn).toBe(false);
      expect(withKey.problem).toContain('API key');
      await ask({ text: 'Chào' }).expect(409);
    });

    it('signs in with the token of the owner, and says when Claude refuses it', async () => {
      const read = async (fresh = '?fresh=1') =>
        (await call('get', `status${fresh}`).expect(200)).body as ClaudeStatus;
      signIn('none');
      process.env.CLAUDE_CODE_OAUTH_TOKEN = 'sk-ant-oat01-good';
      expect(await read()).toMatchObject({
        signedIn: true,
        method: 'token',
        account: null,
        problem: null,
      });
      const good = idOf(await ask({ text: 'Chào' }).expect(201));
      expect((await answer(good)).last.error).toBeUndefined();
      expect(lastRun().env).toContain('CLAUDE_CODE_OAUTH_TOKEN');

      process.env.CLAUDE_CODE_OAUTH_TOKEN = 'sk-ant-oat01-expired';
      const bad = idOf(await ask({ text: 'Chào' }).expect(201));
      expect((await answer(bad)).last.error).toContain('claude setup-token');
      const refused = await read('');
      expect(refused).toMatchObject({ signedIn: false, method: null });
      expect(JSON.stringify(refused)).not.toContain('sk-ant');
      await ask({ text: 'Chào' }).expect(409);

      process.env.CLAUDE_CODE_OAUTH_TOKEN = 'sk-ant-oat01-a\nb';
      expect((await read()).problem).toContain('ngắt dòng');
    });

    it('says so when Claude Code is not installed', async () => {
      await app.close();
      await start({ CLAUDE_CLI_PATH: '/khong/co/claude' });
      const status = (await call('get', 'status')).body as ClaudeStatus;
      expect(status).toMatchObject({ installed: false, signedIn: false });
    });

    it('refuses questions while the plugin is off', async () => {
      await call('put', 'active').send({ active: false }).expect(200);
      const response = await ask({ text: 'Chào' }).expect(409);
      expect(response.body).toMatchObject({ code: 'PLUGIN_OFF' });
    });

    it('answers, and continues the same session', async () => {
      const id = idOf(await ask({ text: 'Màng PE nào quấn tay?' }).expect(201));
      const first = await answer(id);
      expect(first.stream).toContain('event: activity');
      expect(first.stream).toContain('event: delta');
      expect(first.stream.trimEnd().endsWith('event: done\ndata: {}')).toBe(
        true,
      );
      expect(first.thread).toMatchObject({
        title: 'Màng PE nào quấn tay?',
        running: false,
      });
      expect(first.last.text.startsWith('Có, **màng PE')).toBe(true);
      expect(JSON.stringify(first.thread)).not.toContain('request');

      const { args } = lastRun();
      const session = args[args.indexOf('--session-id') + 1];
      await ask({ threadId: id, text: 'Còn quấn máy?' }).expect(201);
      expect((await answer(id)).thread.messages).toHaveLength(4);
      const second = lastRun();
      expect(second.args[second.args.indexOf('--resume') + 1]).toBe(session);
      expect(second.prompt).toBe('Còn quấn máy?');
    });

    it('gives the program no secrets, no shell and no file tools', async () => {
      await answer(idOf(await ask({ text: 'a; rm -rf / $(id)' })));
      let run = lastRun();
      expect(run.env).toContain('CLAUDE_CONFIG_DIR');
      expect(run.env).not.toContain('ANTHROPIC_API_KEY');
      expect(run.env).not.toContain('MONGODB_URI');
      expect(run.args[run.args.indexOf('--tools') + 1]).toBe(
        'WebSearch,WebFetch',
      );
      expect(run.args.join(' ')).not.toContain('rm -rf');
      expect(run.prompt).toBe('a; rm -rf / $(id)');

      await answer(idOf(await ask({ text: 'Không tra web', web: false })));
      run = lastRun();
      expect(run.args[run.args.indexOf('--tools') + 1]).toBe('');
      expect(run.args).not.toContain('--allowedTools');
    });

    it('sends the history as text when the session is gone from the machine', async () => {
      const id = idOf(await ask({ text: 'Câu đầu tiên' }));
      await answer(id);
      const { args } = lastRun();
      rmSync(join(home, `session-${args[args.indexOf('--session-id') + 1]}`));
      await ask({ threadId: id, text: 'Câu thứ hai' });
      const { last } = await answer(id);
      expect(last.error).toBeUndefined();
      const run = lastRun();
      expect(run.args).toContain('--session-id');
      expect(run.prompt).toContain('Người dùng: Câu đầu tiên');
      expect(run.prompt.endsWith('Câu thứ hai')).toBe(true);
    });

    it('writes an article from the catalog and checks it with the code rules', async () => {
      const response = await call('post', 'messages')
        .send({
          mode: 'write',
          brief: {
            keyword: 'màng PE quấn pallet',
            facts: 'Giao trong 24 giờ {{keyword}}',
          },
        })
        .expect(201);
      const { last, thread } = await answer(idOf(response));
      expect(thread.title).toBe('Viết bài: màng PE quấn pallet');
      expect(last.keyword).toBe('màng PE quấn pallet');
      expect(Array.isArray(last.findings)).toBe(true);
      const { prompt } = lastRun();
      expect(prompt).toContain('Từ khóa chính: màng PE quấn pallet');
      expect(prompt).toContain('Giá trên website: 95000 đồng');
      expect(prompt).toContain(
        '- Màng PE 17 micron: https://hupuna.com/mang-pe-17',
      );
      expect(prompt).toContain('Giao trong 24 giờ {{keyword}}');
      expect(prompt).toContain('Từ khóa phụ: (không có)');
    });

    it('keeps the text written so far when stopped, and can ask again', async () => {
      writeFileSync(join(home, 'pause'), '5');
      const id = idOf(await ask({ text: 'CHẠY LÂU', web: false }));
      await ask({ threadId: id, text: 'Chen ngang' }).expect(409);
      await new Promise((done) => setTimeout(done, 1500));
      await call('post', `threads/${id}/stop`).expect(201);
      const stopped = await answer(id);
      expect(stopped.last).toMatchObject({ role: 'assistant', stopped: true });
      expect(stopped.last.text.length).toBeGreaterThan(0);
      expect(stopped.last.text.length).toBeLessThan(40_000);

      writeFileSync(join(home, 'pause'), '0');
      await call('post', `threads/${id}/retry`).expect(201);
      const retried = await answer(id);
      expect(retried.thread.messages).toHaveLength(2);
      expect(retried.last.stopped).toBeUndefined();
    });

    it('shows a usage limit and a crash as errors, not as answers', async () => {
      const limit = await answer(idOf(await ask({ text: 'HẾT HẠN MỨC' })));
      expect(limit.last.error).toContain('giới hạn sử dụng');
      const crash = await answer(idOf(await ask({ text: 'CHẾT ĐỘT NGỘT' })));
      expect(crash.last.error).toBeDefined();
      expect(crash.last.text).toBe('Đang viết dở');
    });

    it('runs two answers at most and stops them when a thread is deleted', async () => {
      writeFileSync(join(home, 'pause'), '5');
      const a = idOf(await ask({ text: 'CHẠY LÂU' }).expect(201));
      await ask({ text: 'CHẠY LÂU' }).expect(201);
      const third = await ask({ text: 'CHẠY LÂU' }).expect(409);
      expect(third.body).toMatchObject({ code: 'TOO_MANY_RUNS' });
      await call('delete', `threads/${a}`).expect(200);
      await call('get', `threads/${a}`).expect(404);
      await ask({ text: 'Chào' }).expect(201);
    });

    it('rejects bad input', async () => {
      await ask({ text: '  ' }).expect(400);
      await ask({ text: 'a', model: '--dangerously-skip-permissions' }).expect(
        400,
      );
      await call('post', 'messages').send({ mode: 'write' }).expect(400);
      await call('get', 'threads/..%2Fx').expect(400);
    });
  },
);

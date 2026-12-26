import {
  Controller,
  Delete,
  Get,
  Headers,
  NotFoundException,
  Param,
  Query,
  type INestApplication,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  EXTERNAL_LINKS,
  type ClaudeActionGroup,
  type ClaudeSkill,
  type ClaudeStatus,
  type ClaudeThread,
} from '@seo/shared';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types';
import { ApiKeyGuard } from '../../core/auth/api-key.guard';
import { CatalogService } from '../../core/catalog/catalog.service';
import { ENV, loadEnv, type Env } from '../../core/config/env';
import { MONGO } from '../../core/db/mongo.module';
import { CompetitorService } from '../../modules/competitor-research/competitor.service';
import { ResearchService } from '../../modules/keyword-research/research.service';
import { ArticleSaver } from './article-saver';
import { Completions } from './completions';
import { ClaudeCliController } from './claude-cli.controller';
import { ClaudeCliRunner } from './claude-cli.runner';
import { ClaudeCliService } from './claude-cli.service';
import { fakeDb } from './testing/fake-db';
import { MemoryThreadStore } from './testing/memory-thread.store';
import { ResearchSource } from './research-source';
import { PermissionStore } from './permission.store';
import { SkillStore } from './skill.store';
import { ThreadStore } from './thread.store';
import { ToolRunner } from './tools/tool-runner';
import { ToolServer } from './tools/tool-server';
import { WriterKnowledge } from '../../core/writer/writer-knowledge';

const KEY = 'k'.repeat(32);
const PASSWORD = 'mật khẩu của chủ';
/** An older Writer, or one that cannot read the catalog, sends no profile. */
let withProfile = false;
const listed: boolean | null = null;
const knowledge = {
  note: () => Promise.resolve(''),
  about: () => Promise.resolve('Màng PE co giãn tới 300%.'),
  topic: () =>
    Promise.resolve({
      sense: 'Màng PE là màng nhựa mỏng.',
      productUrls: ['https://hupuna.com/mang-pe-17'],
      listed,
      confirmed: withProfile ? 'Màng PE: màng quấn, không phải túi.' : '',
      prices: withProfile ? 'Giá: 25.640đ' : '',
      profile: withProfile
        ? 'CÓ. Hupuna có bán "màng PE". Khổ 5cm đến 90cm.'
        : '',
    }),
};
const FAKE = resolve(__dirname, 'testing/fake-claude.mjs');
const catalog = {
  summary: () => ({
    groups: 2,
    products: 53,
    posts: 210,
    pages: 12,
    syncedAt: null,
  }),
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
  groups: () => [{ id: 36, parentId: 0, name: 'Tất cả sản phẩm', count: 1 }],
  linkTargets: () => [
    {
      id: 'p1',
      title: 'Màng PE 17 micron',
      url: 'https://hupuna.com/mang-pe-17',
      kind: 'product',
    },
  ],
};

const pick = <T>(ai: T) => ({
  ai,
  aiReason: null,
  edited: null,
  editedBy: null,
  editedAt: null,
});
const word = (id: number, text: string, status: string, volume: number) => ({
  id,
  text,
  volume,
  status: pick(status),
  clusterId: pick(status === 'keep' ? 9 : null),
  groupId: pick(37),
});
const research = {
  finishedRuns: () =>
    Promise.resolve([
      { id: 40, seeds: ['màng PE'], createdAt: '2026-12-01T00:00:00Z' },
    ]),
  detail: (id: number) => {
    if (id !== 40) throw new NotFoundException(`Không có lượt chạy ${id}`);
    return Promise.resolve({
      run: {
        seeds: ['màng PE'],
        groupId: 16,
        createdAt: '2026-12-01T00:00:00Z',
      },
      keywords: [
        word(1, 'màng PE quấn pallet', 'keep', 900),
        word(2, 'màng PE quấn tay', 'keep', 300),
        word(3, 'tranh chibi', 'drop', 50),
      ],
      clusters: [
        {
          id: 9,
          name: pick('Chọn màng PE quấn pallet'),
          headKeywordId: pick(1),
          intent: pick('commercial'),
          reason: 'Cùng ý mua',
          ownPosition: null,
        },
      ],
    });
  },
};
const competitors = {
  runsPage: () =>
    Promise.resolve({
      items: [
        {
          id: 55,
          focusKeyword: 'thùng carton',
          status: 'done',
          createdAt: '2026-12-02T00:00:00Z',
        },
        {
          id: 56,
          focusKeyword: 'đang chạy',
          status: 'crawling',
          createdAt: '2026-12-02T00:00:00Z',
        },
      ],
    }),
  reading: () =>
    Promise.resolve({
      sources: [{ domain: 'fefco.org', facts: [{ text: 'Mã 0201 có 4 nắp' }] }],
      synthesis: {
        searchNeed: 'Chọn thùng',
        mustHave: [{ topic: 'Số lớp', detail: '3, 5 hoặc 7 lớp' }],
        opportunities: [],
        questions: [],
        conclusion: [],
      },
    }),
  reportDetail: () =>
    Promise.resolve({
      run: {
        focusKeyword: 'thùng carton',
        clusterName: 'thùng carton',
        secondaryKeywords: [],
        intent: null,
        createdAt: '2026-12-02T00:00:00Z',
      },
      serpResults: [
        { position: 1, title: 'Thùng carton giá xưởng', domain: 'doithu.vn' },
      ],
      pages: [
        {
          id: 1,
          url: 'https://doithu.vn/loi',
          domain: 'doithu.vn',
          title: 'Trang lỗi',
          httpStatus: 404,
          crawlError: null,
          position: 2,
          wordCount: null,
        },
        {
          id: 2,
          url: 'https://doithu.vn/thung',
          domain: 'doithu.vn',
          title: 'Thùng carton',
          httpStatus: 200,
          crawlError: null,
          position: 1,
          wordCount: 1400,
        },
      ],
      sections: [
        {
          id: 1,
          pageId: 2,
          tag: 'h2',
          text: 'Thùng 3 lớp và 5 lớp',
          position: 1,
        },
      ],
      comparison: null,
      insight: null,
    }),
};

const deleted: string[] = [];
/** Stands in for two pages of the tool that Claude works with. */
@Controller()
class ToolPages {
  @Get('research/runs')
  runs(@Query('limit') limit: string, @Headers('x-user-email') user: string) {
    return { items: [{ id: 40, user }], total: 47, limit: Number(limit) };
  }

  @Delete('competitors/runs/:id')
  remove(@Param('id') id: string) {
    deleted.push(id);
    return { ok: true };
  }
}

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
        controllers: [ClaudeCliController, ToolPages],
        providers: [
          ClaudeCliService,
          ClaudeCliRunner,
          { provide: ThreadStore, useClass: MemoryThreadStore },
          { provide: CatalogService, useValue: catalog },
          ResearchSource,
          ArticleSaver,
          PermissionStore,
          SkillStore,
          Completions,
          { provide: WriterKnowledge, useValue: knowledge },
          ToolRunner,
          ToolServer,
          { provide: MONGO, useFactory: fakeDb },
          { provide: ResearchService, useValue: research },
          { provide: CompetitorService, useValue: competitors },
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
      await app.listen(0, '127.0.0.1');
      // Claude's work goes through the API's own address.
      const { port } = (
        app.getHttpServer() as unknown as Server
      ).address() as AddressInfo;
      app.get<Env>(ENV).PORT = port;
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
        system: string;
        images: { media_type: string; data: string }[];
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

    const grant = (grants: Record<string, boolean>) =>
      call('put', 'permissions').send({ grants }).expect(200);
    const use = async (threadId: string | undefined, text: string) =>
      answer(idOf(await ask({ threadId, text }).expect(201)));

    it('lets a level decide for every function without a choice of its own', async () => {
      const save = async (body: object) => {
        const { body: groups } = await call('put', 'permissions')
          .send(body)
          .expect(200);
        return (groups as ClaudeActionGroup[]).flatMap((g) => g.actions);
      };
      await save({ grants: { research_list: false } });
      const full = await save({ risks: ['read', 'write', 'paid', 'danger'] });
      expect(full.every((a) => a.granted)).toBe(true);
      const one = await save({ grants: { articles_delete: false } });
      expect(one.filter((a) => !a.granted).map((a) => a.id)).toEqual([
        'articles_delete',
      ]);
      const daily = await save({ risks: ['read', 'write'] });
      expect(
        daily.every(
          (a) => a.granted === (a.risk === 'read' || a.risk === 'write'),
        ),
      ).toBe(true);
      await call('put', 'permissions')
        .send({ risks: ['all'] })
        .expect(400);
    });

    it('looks things up in the tool for the person who asked', async () => {
      const { last, stream } = await use(
        undefined,
        'GỌI research_list {"limit":3}',
      );
      expect(JSON.parse(last.text)).toMatchObject({
        total: 47,
        limit: 3,
        items: [{ user: 'local@seo-tool' }],
      });
      expect(last.steps).toMatchObject([
        { title: 'Để tôi tra thử.', kind: 'note' },
        { title: 'Tìm trên web', detail: 'giá màng PE', ok: true },
        {
          title: 'Xem danh sách lượt nghiên cứu',
          ok: true,
          detail: '47 mục',
        },
      ]);
      expect(last.ms).toBeGreaterThan(0);
      expect(stream).toContain('Xem danh sách lượt nghiên cứu');
      // The key of the run is not in the arguments, where every user of the machine could read it.
      const run = lastRun();
      expect(run.env).toContain('SEO_TOOL_RUN_KEY');
      expect(run.args.join(' ')).toContain('${SEO_TOOL_RUN_KEY}');

      const { last: count } = await use(undefined, 'GỌI tool_overview {}');
      expect(count.text).toContain('"Lượt nghiên cứu từ khóa":47');
      const { last: bad } = await use(
        undefined,
        'GỌI research_list {"limit":500}',
      );
      expect(bad.text).toContain('Dữ liệu chưa đúng');
      expect(bad.steps?.at(-1)?.ok).toBe(false);
    });

    it('only uses what the owner allowed', async () => {
      const names = () =>
        (
          JSON.parse(readFileSync(join(home, 'tools.json'), 'utf8')) as {
            name: string;
          }[]
        ).map((t) => t.name);
      const { last } = await use(undefined, 'GỌI competitors_delete {"id":5}');
      expect(last.text).toContain('chưa cấp quyền');
      expect(last.asks).toMatchObject([
        { kind: 'permission', id: 'competitors_delete', risk: 'danger' },
      ]);
      const { last: asked } = await use(
        undefined,
        'GỌI permissions_request {"ids":["research_list","articles_delete"]}',
      );
      expect(asked.asks?.map((a) => a.id)).toEqual(['articles_delete']);
      expect(names()).toContain('research_list');
      expect(names()).not.toContain('competitors_delete');
      expect(names()).not.toContain('articles_save_written');

      await grant({ research_list: false, articles_save_written: true });
      await use(undefined, 'GỌI permissions_list {}');
      expect(names()).not.toContain('research_list');
      expect(names()).toContain('articles_save_written');
      await grant({ khong_co: true });
      expect(
        JSON.stringify((await call('get', 'permissions')).body),
      ).not.toContain('khong_co');
    });

    it('asks before what cannot be undone, and does it after a later yes', async () => {
      await grant({ competitors_delete: true });
      deleted.length = 0;
      const text = 'GỌI competitors_delete {"id":55}';
      const first = await use(undefined, text);
      expect(first.last.text).toContain('CHƯA LÀM');
      expect(first.last.asks).toMatchObject([
        { kind: 'confirm', id: 'competitors_delete', detail: 'số 55' },
      ]);
      // Asking the same question again is not a yes, and neither is one in another conversation.
      await call('post', `threads/${first.thread.id}/retry`).expect(201);
      expect((await answer(first.thread.id)).last.text).toContain('CHƯA LÀM');
      expect((await use(undefined, text)).last.text).toContain('CHƯA LÀM');
      expect(deleted).toEqual([]);
      await use(first.thread.id, text);
      expect(deleted).toEqual(['55']);
      expect((await use(first.thread.id, text)).last.text).toContain(
        'CHƯA LÀM',
      );
      expect(deleted).toEqual(['55']);
    });

    it('serves the tool only to a run in progress', async () => {
      await use(undefined, 'GỌI permissions_list {}');
      const { args } = lastRun();
      const { seo } = (
        JSON.parse(args[args.indexOf('--mcp-config') + 1]) as {
          mcpServers: { seo: { url: string } };
        }
      ).mcpServers;
      expect(seo.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
      const response = await fetch(seo.url, {
        method: 'POST',
        headers: { authorization: 'Bearer undefined' },
        body: '{}',
      });
      expect(response.status).toBe(401);
    });

    it('keeps the skills of the owner and lets Claude read them', async () => {
      const text =
        '---\nname: cach-chao\ndescription: Dùng khi chào khách\n---\n\nChào ngắn.';
      const files = [{ path: 'SKILL.md', content: text }];
      await call('put', 'skills/ten-khac').send({ files }).expect(400);
      await call('put', 'skills/cach-chao')
        .send({ files: [{ path: '../x.md', content: '' }] })
        .expect(400);
      await call('put', 'skills/cach-chao').send({ files }).expect(200);
      const read = 'GỌI skill_read {"name":"cach-chao"}';
      expect((await use(undefined, read)).last.text).toContain('Chào ngắn.');
      const prompt = () => {
        return lastRun().system;
      };
      expect(prompt()).toContain('- cach-chao: Dùng khi chào khách');
      expect(prompt()).toContain('https://tool-seo-web.vercel.app/writing/12');
      expect(prompt()).not.toContain('{{');

      await call('put', 'skills/cach-chao/enabled')
        .send({ enabled: false })
        .expect(200);
      expect((await use(undefined, read)).last.text).toContain(
        'Không có skill',
      );
      expect(prompt()).not.toContain('cach-chao');

      await grant({ skills_save: true });
      const change = {
        name: 'cach-chao',
        files: [{ path: 'references/mau.md', content: 'Mẫu' }],
      };
      await use(undefined, `GỌI skills_save ${JSON.stringify(change)}`);
      const saved = (await call('get', 'skills').expect(200))
        .body as ClaudeSkill[];
      expect(
        saved.find((s) => s.name === 'cach-chao')?.files.map((f) => f.path),
      ).toEqual(['SKILL.md', 'references/mau.md']);
      await call('delete', 'skills/cach-chao').expect(200);
      expect(JSON.stringify((await call('get', 'skills')).body)).not.toContain(
        'cach-chao',
      );
    });

    it('lists finished runs and the topics to write', async () => {
      const { body } = await call('get', 'sources').expect(200);
      expect(body).toEqual([
        {
          type: 'keywords',
          id: 40,
          label: 'màng PE',
          createdAt: '2026-12-01T00:00:00Z',
        },
        {
          type: 'competitors',
          id: 55,
          label: 'thùng carton',
          createdAt: '2026-12-02T00:00:00Z',
        },
      ]);
      const topics = await call('get', 'sources/keywords/40/topics').expect(
        200,
      );
      expect(topics.body).toEqual([
        {
          name: 'Chọn màng PE quấn pallet',
          keyword: 'màng PE quấn pallet',
          secondary: ['màng PE quấn tay'],
          intent: 'commercial',
        },
      ]);
      await call('get', 'sources/keywords/41/topics').expect(404);
      await call('get', 'sources/khac/40/topics').expect(400);
    });

    it('analyzes a keyword run and a competitor run without pasted text', async () => {
      const first = await ask({
        mode: 'analyze',
        source: { type: 'keywords', id: 40 },
      }).expect(201);
      const { thread } = await answer(idOf(first));
      expect(thread.title).toBe('Phân tích từ khóa: màng PE');
      expect(lastRun().prompt).toContain(
        'màng PE quấn pallet (900 lượt tìm/tháng)',
      );
      expect(lastRun().prompt).not.toContain('tranh chibi');

      const second = await ask({
        mode: 'analyze',
        source: { type: 'competitors', id: 55 },
        text: 'Xem kỹ giá',
      }).expect(201);
      await answer(idOf(second));
      expect(lastRun().prompt).toContain('H2: Thùng 3 lớp và 5 lớp');
      expect(lastRun().prompt).toContain('Số lớp: 3, 5 hoặc 7 lớp');
      expect(lastRun().prompt).toContain('Mã 0201 có 4 nắp (fefco.org)');
      expect(lastRun().prompt).toContain('Xem kỹ giá');
      expect(lastRun().prompt).not.toContain('Trang lỗi');
      await ask({ mode: 'analyze' }).expect(400);
    });

    it('writes from a run and saves the article once to "Bài viết"', async () => {
      const sent: { url: string; body: Record<string, unknown> }[] = [];
      let failing = true;
      const fetching = jest
        .spyOn(globalThis, 'fetch')
        .mockImplementation((url, init) => {
          if (init?.method !== 'POST')
            return Promise.resolve(Response.json({ id: 98 }));
          sent.push({
            url: String(url),
            body: JSON.parse(init.body as string) as Record<string, unknown>,
          });
          return Promise.resolve(
            failing
              ? Response.json(
                  { code: 'BE_ERROR', message: 'Chưa lưu được' },
                  { status: 502 },
                )
              : Response.json({ id: 98 }),
          );
        });
      try {
        const id = idOf(
          await ask({
            mode: 'write',
            source: { type: 'keywords', id: 40 },
            brief: {
              keyword: 'màng PE quấn pallet',
              secondary: ['màng PE quấn tay'],
            },
          }).expect(201),
        );
        const { last } = await answer(id);
        expect(lastRun().prompt).toContain('Cụm: Chọn màng PE quấn pallet');
        const path = `threads/${id}/messages/${last.id}/article`;
        const failed = await call('post', path).expect(502);
        expect(failed.body).toMatchObject({ message: 'Chưa lưu được' });
        failing = false;
        const saves = await Promise.all([
          call('post', path),
          call('post', path),
        ]);
        expect(saves.map((s) => s.body as unknown)).toEqual([
          { articleId: 98 },
          { articleId: 98 },
        ]);
        await call('post', path).expect(201, { articleId: 98 });
        expect(sent).toHaveLength(2);
        expect(sent[1].url).toMatch(/\/writing\/articles\/import$/);
        expect(sent[1].body).toMatchObject({
          focusKeyword: 'màng PE quấn pallet',
          groupId: 37,
          intent: 'commercial',
        });
        const { links } = sent[1].body.draft as { links: { url: string }[] };
        // Known pages of the website and approved outside pages stay; a competitor's page does not.
        expect(links.map((l) => l.url)).toContain(EXTERNAL_LINKS[0].url);
        expect(
          links.every(
            (l) =>
              l.url === EXTERNAL_LINKS[0].url ||
              l.url.startsWith('https://hupuna.com/mang-pe-17'),
          ),
        ).toBe(true);
        expect(sent[1].body.images).toMatchObject([
          { alt: 'Màng PE quấn pallet hàng trong kho', sectionIndex: -1 },
          { sectionIndex: 1, placement: 'bottom' },
        ]);
        expect((await answer(id)).last.articleId).toBe(98);

        const chat = idOf(await ask({ text: 'Chào' }).expect(201));
        const plain = (await answer(chat)).last;
        await call(
          'post',
          `threads/${chat}/messages/${plain.id}/article`,
        ).expect(409);
      } finally {
        fetching.mockRestore();
      }
    });

    it('offers the same outside pages as the Writer', () => {
      const file = join(
        __dirname,
        '../../../../writer/writer/external-links.json',
      );
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(EXTERNAL_LINKS);
    });

    describe('writing from the form "Viết bài mới"', () => {
      const brief = {
        keyword: 'màng PE quấn pallet',
        words: 1400,
        intents: ['commercial'],
        questions: ['Quấn mấy vòng là đủ?'],
        groupId: 36,
        style: { tone: 'chuyen_gia', h2Count: 5, allowH3: false },
      };
      const send = async (body: object = {}) => {
        const id = idOf(
          await ask({ mode: 'write', brief, ...body }).expect(201),
        );
        return (await answer(id)).last;
      };

      it('gives Claude everything chosen in the form, the rules and the knowledge', async () => {
        withProfile = true;
        await send();
        withProfile = false;
        const { prompt } = lastRun();
        for (const part of [
          'Quấn mấy vòng là đủ?',
          'so sánh, tham khảo trước khi mua',
          'đúng 5 mục H2',
          'không dùng H3',
          'Màng PE co giãn tới 300%.',
          'Từ nội bộ, kể chuyện nguồn',
          'Màng PE là màng nhựa mỏng.',
          'Khổ 5cm đến 90cm.',
          'Màng PE: màng quấn, không phải túi.',
        ])
          expect(prompt).toContain(part);
        expect(prompt).not.toContain('{{');
      });

      it('fixes the article once and keeps only a better version', async () => {
        const first = readFileSync(
          resolve(__dirname, 'testing/article.md'),
          'utf8',
        );
        writeFileSync(join(home, 'revised.md'), 'Hỏng');
        const kept = await send();
        expect(kept.text.trim()).toBe(first.trim());
        expect(kept.findings?.length).toBeGreaterThan(0);
        const { prompt } = JSON.parse(
          readFileSync(join(home, 'last-revise.json'), 'utf8'),
        ) as { prompt: string };
        expect(prompt).toContain(kept.findings?.[0].message);
        expect(prompt).toContain('cần ít nhất 3 ảnh');
        expect(kept.steps?.at(-2)?.detail).toContain('giữ bản trước');
      });

      it('corrects the finished article against the product data', async () => {
        const first =
          'Chọn đúng loại thì kiện hàng không xê dịch khi xe phanh gấp.';
        writeFileSync(
          join(home, 'fixes.json'),
          JSON.stringify([
            { cu: first, moi: 'Khổ 90 cm có giá tham khảo từ 25.640đ.' },
            { cu: 'Cuộn nhỏ, một người cầm được.', moi: 'Cuộn nặng 77 kg.' },
          ]),
        );
        withProfile = true;
        try {
          const last = await send();
          expect(last.text).toContain('giá tham khảo từ 25.640đ');
          expect(last.findings?.map((f) => f.ruleId)).not.toContain('WR-60');
          expect(last.text).not.toContain(first);
          expect(last.text).not.toContain('77 kg');
          expect(last.steps?.at(-1)?.detail).toBe('đã sửa 1 chỗ');
          const { prompt } = JSON.parse(
            readFileSync(join(home, 'last-factcheck.json'), 'utf8'),
          ) as { prompt: string };
          expect(prompt).toContain('17–20 micron');
        } finally {
          withProfile = false;
          rmSync(join(home, 'fixes.json'));
        }
      });

      it('saves the finished article by itself, and keeps the answer when that fails', async () => {
        let ok = false;
        const fetching = jest
          .spyOn(globalThis, 'fetch')
          .mockImplementation(() =>
            Promise.resolve(
              ok
                ? Response.json({ id: 98 })
                : Response.json({ message: 'Lỗi' }, { status: 502 }),
            ),
          );
        try {
          const failed = await send({ save: true });
          expect(failed.text).toContain('Màng PE');
          expect(failed.articleId).toBeUndefined();
          ok = true;
          expect((await send({ save: true })).articleId).toBe(98);
          expect((await send()).articleId).toBeUndefined();
        } finally {
          fetching.mockRestore();
        }
      });
    });

    it.each([
      ['opus-5-6', 'claude-opus-5-6'],
      ['opus', 'claude-opus-5-5'],
      ['sonnet', 'claude-sonnet-5-6'],
      ['sonnet-5-5', 'claude-sonnet-5-5'],
      ['haiku', 'claude-haiku-5-5'],
    ])('runs %s at the version the owner chose', async (model, cli) => {
      await call('post', 'complete')
        .send({ model, prompt: 'Chào' })
        .expect(201);
      const { args } = lastRun();
      expect(args[args.indexOf('--model') + 1]).toBe(cli);
    });

    it('answers the Writer once, without tools or a conversation', async () => {
      const path = 'complete';
      await call('post', path).send({ model: 'gpt', prompt: 'a' }).expect(400);
      const ok = await call('post', path)
        .send({ model: 'haiku', prompt: '<quy_tac>Ngắn</quy_tac>\nChào' })
        .expect(201);
      expect(ok.text).toContain('event: result');
      const { args, prompt, env } = lastRun();
      expect(prompt).toContain('<quy_tac>');
      expect(args).toContain('--no-session-persistence');
      expect(args).not.toContain('--effort');
      // The file of the instructions is gone with the run.
      expect(existsSync(args[args.indexOf('--system-prompt-file') + 1])).toBe(
        false,
      );
      expect(args).not.toContain('--mcp-config');
      expect(args[args.indexOf('--tools') + 1]).toBe('');
      expect(env).not.toContain('SEO_TOOL_RUN_KEY');
      expect(args).not.toContain('--allowedTools');
      const kept = await call('post', path)
        .send({
          model: 'haiku',
          system: 'Tài liệu dùng chung',
          prompt: 'Mục 2',
          effort: 'low',
        })
        .expect(201);
      const shared = lastRun();
      // Only the instructions are kept between calls, so the shared part must sit there.
      expect(shared.system).toContain('Hupuna');
      expect(shared.system).toContain('Tài liệu dùng chung');
      expect(shared.prompt).toBe('Mục 2');
      expect(kept.text).toContain('"usage":{"input":11,"cached":22');
      expect(shared.args[shared.args.indexOf('--effort') + 1]).toBe('low');
      await call('post', path)
        .send({ model: 'haiku', prompt: 'Tra web', web: true })
        .expect(201);
      const web = lastRun().args;
      expect(web[web.indexOf('--allowedTools') + 1]).toBe('WebSearch,WebFetch');
      password = 'sai';
      await call('post', path)
        .send({ model: 'haiku', prompt: 'a' })
        .expect(403);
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
        'WebSearch,WebFetch,ToolSearch',
      );
      expect(run.args.join(' ')).not.toContain('rm -rf');
      expect(run.prompt).toBe('a; rm -rf / $(id)');

      await answer(idOf(await ask({ text: 'Không tra web', web: false })));
      run = lastRun();
      expect(run.args[run.args.indexOf('--tools') + 1]).toBe('ToolSearch');
      expect(run.args[run.args.indexOf('--allowedTools') + 1]).toBe(
        'ToolSearch,mcp__seo',
      );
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

    describe('pictures', () => {
      const PNG = 'iVBORw0KGgoAAAANSUhEUg==';
      const JPG = '/9j/4AAQSkZJRg==';

      it('shows Claude the pictures of a question and keeps them for the page', async () => {
        const id = idOf(
          await ask({ text: 'Ảnh này sai gì?', images: [PNG, JPG] }).expect(
            201,
          ),
        );
        const { thread } = await answer(id);
        const run = lastRun();
        expect(run.prompt).toBe('Ảnh này sai gì?');
        expect(run.images).toEqual([
          { type: 'base64', media_type: 'image/png', data: PNG },
          { type: 'base64', media_type: 'image/jpeg', data: JPG },
        ]);
        const [first] = thread.messages[0].images!;
        const file = await call('get', `images/${first}`).expect(200);
        expect(file.headers['content-type']).toBe('image/png');
        expect((file.body as Buffer).toString('base64')).toBe(PNG);

        // The session still knows them, so the next question goes as plain text.
        await ask({ threadId: id, text: 'Còn gì nữa?' }).expect(201);
        await answer(id);
        expect(lastRun().args).not.toContain('--input-format');

        password = 'sai';
        await call('get', `images/${first}`).expect(403);
        password = PASSWORD;
        await call('delete', `threads/${id}`).expect(200);
        await call('get', `images/${first}`).expect(404);
      });

      it('sends earlier pictures again when the session is gone', async () => {
        const id = idOf(await ask({ text: 'Xem ảnh', images: [PNG] }));
        await answer(id);
        const { args } = lastRun();
        rmSync(join(home, `session-${args[args.indexOf('--session-id') + 1]}`));
        await ask({ threadId: id, text: 'Và ảnh này', images: [JPG] });
        await answer(id);
        expect(lastRun().images.map((i) => i.data)).toEqual([PNG, JPG]);
        expect(lastRun().prompt).toContain('Người dùng [kèm 1 ảnh]: Xem ảnh');
      });

      it('takes pictures when analysing, writing and for the Writer', async () => {
        const analyze = { mode: 'analyze', text: 'Bài này', images: [PNG] };
        await answer(idOf(await ask(analyze).expect(201)));
        expect(lastRun().images).toHaveLength(1);
        expect(lastRun().prompt).toContain('gửi kèm 1 ảnh');
        const write = { mode: 'write', brief: { keyword: 'màng PE' } };
        await answer(idOf(await ask({ ...write, images: [PNG] }).expect(201)));
        expect(lastRun().images).toHaveLength(1);
        await call('post', 'complete')
          .send({ model: 'haiku', prompt: 'Xem', images: [JPG] })
          .expect(201);
        expect(lastRun().images).toHaveLength(1);
      });

      it('refuses other files and too many pictures', async () => {
        const pdf = Buffer.from('%PDF-1.7 ...').toString('base64');
        const bad = await ask({ text: 'a', images: [pdf] }).expect(400);
        expect(bad.body).toMatchObject({ code: 'BAD_IMAGE' });
        await ask({ text: 'a', images: Array(6).fill(PNG) }).expect(400);
        await ask({ text: 'a', images: ['không phải base64'] }).expect(400);
      });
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

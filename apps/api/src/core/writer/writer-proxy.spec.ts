import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ENV } from '../config/env';
import { WriterProxyController } from './writer-proxy.controller';

const KEY = 'k'.repeat(32);
type Seen = { url: string; headers: IncomingMessage['headers']; body: string };

describe('writer proxy', () => {
  let writer: Server;
  let app: NestExpressApplication;
  let base = '';
  let seen: Seen;
  let upstreamRequests = 0;
  let release: () => void;
  let upstreamClosed: Promise<void>;
  const env = { API_KEY: KEY, WRITER_URL: '' };

  beforeAll(async () => {
    writer = createServer((req, res) => {
      upstreamRequests++;
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        seen = { url: req.url ?? '', headers: req.headers, body };
        if (req.url?.includes('stream')) {
          upstreamClosed = new Promise((done) => res.on('close', done));
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          res.write('event: status\ndata: {"n":1}\n\n');
          release = () => res.end('event: done\ndata: {"n":2}\n\n');
        } else {
          res.writeHead(409, { 'content-type': 'application/json' });
          res.end('{"code":"BUSY"}');
        }
      });
    });
    await new Promise<void>((r) => writer.listen(0, '127.0.0.1', r));
    env.WRITER_URL = `http://127.0.0.1:${(writer.address() as AddressInfo).port}`;
    const module = await Test.createTestingModule({
      controllers: [WriterProxyController],
      providers: [{ provide: ENV, useValue: env }],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
    writer.closeAllConnections();
    writer.close();
  });

  it('forwards path, query, body and the internal key, and copies the answer', async () => {
    const r = await fetch(`${base}/writing/articles/1/approve?x=a%20b`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user-email': 'a@x.vn' },
      body: JSON.stringify({ draftVersionId: 3 }),
    });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ code: 'BUSY' });
    expect(seen.url).toBe('/writing/articles/1/approve?x=a%20b');
    expect(seen.headers['x-internal-key']).toBe(KEY);
    expect(seen.headers['x-user-email']).toBe('a@x.vn');
    expect(JSON.parse(seen.body)).toEqual({ draftVersionId: 3 });
  });

  it('passes each event on as soon as it arrives', async () => {
    const r = await fetch(`${base}/writing/stream`, { method: 'POST' });
    expect(r.headers.get('x-accel-buffering')).toBe('no');
    const reader = r.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toContain('"n":1');
    release();
    let rest = '';
    for (let x = await reader.read(); !x.done; x = await reader.read())
      rest += new TextDecoder().decode(x.value);
    expect(rest).toContain('"n":2');
  });

  it('keeps internal job staging and commit outside the public writing proxy', async () => {
    const before = upstreamRequests;
    for (const path of [
      '/internal/writing/jobs',
      '/internal/writing/jobs/example/commit',
    ]) {
      const result = await fetch(base + path, { method: 'POST' });
      expect(result.status).toBe(404);
    }
    expect(upstreamRequests).toBe(before);
  });

  it('stops the writer when the caller goes away', async () => {
    const abort = new AbortController();
    const r = await fetch(`${base}/writing/stream`, { signal: abort.signal });
    await r.body!.getReader().read();
    abort.abort();
    await upstreamClosed;
  });

  it('answers 502 WRITER_DOWN when the writer is not running', async () => {
    const url = env.WRITER_URL;
    env.WRITER_URL = 'http://127.0.0.1:1';
    const r = await fetch(`${base}/writing/articles`);
    env.WRITER_URL = url;
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ code: 'WRITER_DOWN' });
  });
});

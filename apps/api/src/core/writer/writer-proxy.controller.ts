import { All, Controller, Inject, Req, Res } from '@nestjs/common';
import { AI_MODELS_HEADER } from '@seo/shared';
import type { Request, Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { ENV, type Env } from '../config/env';

/** Everything under /writing goes to the Python writer service; its event streams pass through unbuffered. */
@Controller()
export class WriterProxyController {
  constructor(@Inject(ENV) private readonly env: Env) {}

  @All(['writing/*path', 'images/generated/*path'])
  async forward(@Req() req: Request, @Res() res: Response): Promise<void> {
    // A closed tab must stop the model call behind the stream.
    const gone = new AbortController();
    res.on('close', () => gone.abort());

    const headers: Record<string, string> = {
      'x-internal-key': this.env.API_KEY,
      'x-user-email': String(req.headers['x-user-email'] ?? 'local@seo-tool'),
    };
    // The owner picked their own Claude for this request; the plugin checks the password when the Writer calls it.
    for (const name of ['x-claude-model', 'x-admin-password'])
      if (req.headers['x-claude-model'] && req.headers[name])
        headers[name] = String(req.headers[name]);
    const models = req.headers[AI_MODELS_HEADER];
    if (typeof models === 'string') headers[AI_MODELS_HEADER] = models;
    const hasBody =
      !['GET', 'HEAD'].includes(req.method) && req.body !== undefined;
    if (hasBody) headers['content-type'] = 'application/json';

    try {
      const upstream = await fetch(`${this.env.WRITER_URL}${req.originalUrl}`, {
        method: req.method,
        headers,
        body: hasBody ? JSON.stringify(req.body) : undefined,
        signal: gone.signal,
      });
      const type = upstream.headers.get('content-type');
      res.status(upstream.status);
      if (type) res.setHeader('content-type', type);

      if (type?.includes('text/event-stream') && upstream.body) {
        res.setHeader('cache-control', 'no-cache');
        res.setHeader('x-accel-buffering', 'no');
        res.flushHeaders();
        await pipeline(Readable.fromWeb(upstream.body as ReadableStream), res);
        return;
      }
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      if (res.headersSent || gone.signal.aborted) {
        res.end();
        return;
      }
      res
        .status(502)
        .json({ code: 'WRITER_DOWN', message: 'Dịch vụ viết bài chưa chạy' });
    }
  }
}

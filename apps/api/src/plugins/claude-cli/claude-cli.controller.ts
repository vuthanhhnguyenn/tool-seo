import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ClaudeSendSchema, ClaudeSourceSchema } from '@seo/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { parse } from '../../core/common/parse';
import { ClaudeCliService } from './claude-cli.service';
import { OwnerGuard } from './owner.guard';

/** Tunnels and proxies close a stream that stays silent. */
const HEARTBEAT_MS = 15_000;
const id = (value: string) => parse(z.uuid(), value);

@Controller('claude-cli')
@UseGuards(OwnerGuard)
export class ClaudeCliController {
  constructor(private readonly service: ClaudeCliService) {}

  @Get('status')
  status(@Query('fresh') fresh?: string) {
    return this.service.status(fresh === '1');
  }

  @Put('active')
  setActive(@Body() body: unknown) {
    return this.service.setActive(
      parse(z.object({ active: z.boolean() }), body).active,
    );
  }

  @Get('threads')
  list() {
    return this.service.list();
  }

  @Get('threads/:id')
  get(@Param('id') threadId: string) {
    return this.service.get(id(threadId));
  }

  @Delete('threads/:id')
  @HttpCode(200)
  async delete(@Param('id') threadId: string) {
    await this.service.delete(id(threadId));
    return { ok: true };
  }

  @Get('sources')
  sources() {
    return this.service.listSources();
  }

  @Get('sources/:type/:id/topics')
  topics(@Param('type') type: string, @Param('id') run: string) {
    return this.service.topics(
      parse(ClaudeSourceSchema, { type, id: Number(run) }),
    );
  }

  @Post('threads/:id/messages/:messageId/article')
  saveArticle(
    @Param('id') threadId: string,
    @Param('messageId') messageId: string,
    @Headers('x-user-email') user = 'local@seo-tool',
  ) {
    return this.service.saveArticle(id(threadId), id(messageId), user);
  }

  @Post('messages')
  send(@Body() body: unknown) {
    return this.service.send(parse(ClaudeSendSchema, body));
  }

  @Post('threads/:id/retry')
  retry(@Param('id') threadId: string) {
    return this.service.retry(id(threadId));
  }

  @Post('threads/:id/stop')
  async stop(@Param('id') threadId: string) {
    await this.service.stop(id(threadId));
    return { ok: true };
  }

  @Get('threads/:id/stream')
  stream(@Param('id') threadId: string, @Res() res: Response): void {
    const run = id(threadId);
    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    res.setHeader('cache-control', 'no-cache');
    res.setHeader('x-accel-buffering', 'no');
    res.flushHeaders();
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
    let unsubscribe = () => {};
    res.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
    unsubscribe = this.service.subscribe(run, ({ name, data }) => {
      res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
      if (name === 'done') res.end();
    });
  }
}

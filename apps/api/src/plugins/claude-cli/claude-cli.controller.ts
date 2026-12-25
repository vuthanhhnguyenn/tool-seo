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
import {
  ClaudeGrantsSchema,
  ClaudeImagesSchema,
  ClaudeModelSchema,
  ClaudeSendSchema,
  ClaudeSkillSaveSchema,
  ClaudeSourceSchema,
} from '@seo/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { parse } from '../../core/common/parse';
import { readImages } from './cli-image';
import { ClaudeCliService } from './claude-cli.service';
import { CLAUDE_EFFORTS } from './claude-cli.runner';
import { Completions } from './completions';
import { OwnerGuard } from './owner.guard';
import { PermissionStore } from './permission.store';
import { SkillStore } from './skill.store';

/** Tunnels and proxies close a stream that stays silent. */
const HEARTBEAT_MS = 15_000;
const id = (value: string) => parse(z.uuid(), value);

@Controller('claude-cli')
@UseGuards(OwnerGuard)
export class ClaudeCliController {
  constructor(
    private readonly service: ClaudeCliService,
    private readonly permissions: PermissionStore,
    private readonly skills: SkillStore,
    private readonly completions: Completions,
  ) {}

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

  @Get('permissions')
  listPermissions() {
    return this.permissions.groups();
  }

  @Put('permissions')
  savePermissions(@Body() body: unknown) {
    const chosen = parse(ClaudeGrantsSchema, body);
    return 'risks' in chosen
      ? this.permissions.setLevel(chosen.risks)
      : this.permissions.save(chosen.grants);
  }

  @Get('skills')
  listSkills() {
    return this.skills.list();
  }

  @Put('skills/:name')
  saveSkill(@Param('name') name: string, @Body() body: unknown) {
    return this.skills.save(name, parse(ClaudeSkillSaveSchema, body));
  }

  @Put('skills/:name/enabled')
  switchSkill(@Param('name') name: string, @Body() body: unknown) {
    return this.skills.setEnabled(
      name,
      parse(z.object({ enabled: z.boolean() }), body).enabled,
    );
  }

  /** A built-in skill goes back to its original text, any other is deleted. */
  @Delete('skills/:name')
  async removeSkill(@Param('name') name: string) {
    await this.skills.remove(name);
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
  send(
    @Body() body: unknown,
    @Headers('x-user-email') user = 'local@seo-tool',
  ) {
    return this.service.send(parse(ClaudeSendSchema, body), user);
  }

  @Get('images/:id')
  async image(@Param('id') imageId: string, @Res() res: Response) {
    const { type, data } = await this.service.image(id(imageId));
    res.setHeader('x-content-type-options', 'nosniff');
    res.type(type).send(Buffer.from(data, 'base64'));
  }

  @Post('threads/:id/retry')
  retry(
    @Param('id') threadId: string,
    @Headers('x-user-email') user = 'local@seo-tool',
  ) {
    return this.service.retry(id(threadId), user);
  }

  @Post('threads/:id/stop')
  async stop(@Param('id') threadId: string) {
    await this.service.stop(id(threadId));
    return { ok: true };
  }

  /** For the Writer, when the owner picked their Claude on a writing page: it passes their password on. */
  @Post('complete')
  async complete(@Body() body: unknown, @Res() res: Response): Promise<void> {
    const input = parse(
      z.object({
        model: ClaudeModelSchema,
        prompt: z.string().min(1),
        system: z.string().optional(),
        effort: z.enum(CLAUDE_EFFORTS).optional(),
        web: z.boolean().default(false),
        images: ClaudeImagesSchema.default([]),
      }),
      body,
    );
    const images = readImages(input.images);
    const gone = new AbortController();
    const send = openStream(res, () => gone.abort());
    const outcome = await this.completions.complete(
      { ...input, images, signal: gone.signal },
      (text) => send('delta', { text }),
    );
    if (outcome?.type === 'result')
      send('result', { text: outcome.text, usage: outcome.usage });
    else if (outcome)
      send('error', { message: outcome.message, code: outcome.code });
    res.end();
  }

  @Get('threads/:id/stream')
  stream(@Param('id') threadId: string, @Res() res: Response): void {
    const run = id(threadId);
    let unsubscribe = () => {};
    const send = openStream(res, () => unsubscribe());
    unsubscribe = this.service.subscribe(run, ({ name, data }) => {
      send(name, data);
      if (name === 'done') res.end();
    });
  }
}

/** Starts an event stream and returns how to write to it. */
function openStream(res: Response, onClose: () => void) {
  res.setHeader('content-type', 'text/event-stream; charset=utf-8');
  res.setHeader('cache-control', 'no-cache');
  res.setHeader('x-accel-buffering', 'no');
  res.flushHeaders();
  const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
  res.on('close', () => {
    clearInterval(heartbeat);
    onClose();
  });
  return (name: string, data: unknown) =>
    res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
}

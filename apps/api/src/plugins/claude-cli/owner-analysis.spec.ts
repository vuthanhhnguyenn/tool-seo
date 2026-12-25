import {
  Body,
  Controller,
  Module,
  Post,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { AddressInfo } from 'node:net';
import type { Env } from '../../core/config/env';
import type { AiSettingsService } from '../../core/llm/ai-settings.service';
import type { LlmRequest } from '../../core/llm/llm.type';
import { OwnerModel } from '../../core/llm/owner-model';
import { RoutedProvider } from '../../core/llm/routed-provider';
import {
  runModels,
  runModelsMiddleware,
  withRunModels,
} from '../../core/llm/run-models';
import type { Completions } from './completions';
import { OwnerAnalysis } from './owner-analysis';
import { OwnerGuard } from './owner.guard';

const PASSWORD = 'mật khẩu riêng dài';
const complete = jest.fn();
const owner = new OwnerModel();
const analysis = new OwnerAnalysis(
  new OwnerGuard({ CLAUDE_CLI_PASSWORD: PASSWORD } as Env),
  owner,
  { complete } as unknown as Completions,
);
analysis.onModuleInit();

@Controller('research')
class EchoController {
  @Post()
  echo(@Body() body: unknown) {
    return { body, picked: runModels() ?? null };
  }
}

@Module({ controllers: [EchoController] })
class EchoModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(analysis.use.bind(analysis), runModelsMiddleware)
      .forRoutes('research');
  }
}

it('runs research with the owner Claude only when their password is right', async () => {
  const app = await NestFactory.create(EchoModule, { logger: false });
  await app.listen(0);
  const { port } = (
    app.getHttpServer() as { address(): AddressInfo }
  ).address();
  const send = async (headers: Record<string, string>) => {
    const res = await fetch(`http://127.0.0.1:${port}/research`, {
      method: 'POST',
      headers,
    });
    return {
      status: res.status,
      picked: ((await res.json()) as { picked?: unknown }).picked,
    };
  };
  const reviewModels = [{ providerId: 'p', model: 'm' }];
  const right = { 'x-admin-password': encodeURIComponent(PASSWORD) };
  try {
    expect(await send({})).toEqual({ status: 201, picked: null });
    expect((await send({ 'x-claude-model': 'opus' })).status).toBe(403);
    expect(await send({ 'x-claude-model': 'opus', ...right })).toEqual({
      status: 201,
      picked: { claude: 'opus' },
    });
    // The choice cannot be slipped in through the header that needs no password.
    expect(
      await send({
        'x-ai-models': encodeURIComponent(
          JSON.stringify({ claude: 'opus', reviewModels }),
        ),
      }),
    ).toEqual({ status: 201, picked: { reviewModels } });
    expect(
      await send({
        'x-claude-model': 'haiku',
        ...right,
        'x-ai-models': encodeURIComponent(JSON.stringify({ reviewModels })),
      }),
    ).toEqual({ status: 201, picked: { claude: 'haiku', reviewModels } });
  } finally {
    await app.close();
  }
});

it('answers the AI steps of such a run, and reports what Claude reports', async () => {
  const configsForTask = jest.fn().mockResolvedValue([]);
  const provider = new RoutedProvider(
    { configsForTask } as unknown as AiSettingsService,
    owner,
  );
  const request: LlmRequest = {
    tier: 'lite',
    system: 'Hệ thống',
    prompt: 'Lọc từ khóa',
    schemaName: 's',
    jsonSchema: { type: 'object' },
    temperature: 0,
    maxOutputTokens: 100,
  };
  const ask = () =>
    withRunModels({ claude: 'sonnet' }, () => provider.generate(request));

  complete.mockResolvedValueOnce({ type: 'result', text: 'Đây: {"a":1}\n' });
  expect(await ask()).toEqual({ text: '{"a":1}', model: 'claude-cli/sonnet' });
  const [[input]] = complete.mock.calls as [
    [{ prompt: string; system: string }],
  ];
  expect(input.system).toBe('Hệ thống');
  expect(input.prompt).toContain('Lọc từ khóa');
  expect(input.prompt).toContain('<schema>{"type":"object"}</schema>');
  expect(configsForTask).not.toHaveBeenCalled();

  complete.mockResolvedValueOnce({
    type: 'error',
    code: 'limit',
    message: 'hết lượt',
  });
  await expect(ask()).rejects.toThrow('Claude của bạn: hết lượt');
});

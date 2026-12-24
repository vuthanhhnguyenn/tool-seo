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
import { runModels, runModelsMiddleware } from './run-models';

@Controller('echo')
class EchoController {
  @Post()
  async echo(@Body() body: unknown) {
    await new Promise((done) => setTimeout(done, 5));
    return { body, picked: runModels() ?? null };
  }
}

@Module({ controllers: [EchoController] })
class EchoModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(runModelsMiddleware).forRoutes('*path');
  }
}

it('keeps the picked models of parallel requests apart, after the body is read', async () => {
  const app = await NestFactory.create(EchoModule, { logger: false });
  await app.listen(0);
  const { port } = (
    app.getHttpServer() as { address(): AddressInfo }
  ).address();
  const send = async (model?: string) => {
    const picked = model ? { models: [{ providerId: 'p', model }] } : null;
    const response = await fetch(`http://127.0.0.1:${port}/echo`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(picked && {
          'x-ai-models': encodeURIComponent(JSON.stringify(picked)),
        }),
      },
      body: JSON.stringify({ a: 1 }),
    });
    expect(await response.json()).toEqual({ body: { a: 1 }, picked });
  };
  await Promise.all([send('m1'), send(), send('m2')]);
  await app.close();
});

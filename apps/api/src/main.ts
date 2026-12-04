import { existsSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { loadEnv } from './core/config/env';

if (existsSync('.env')) {
  process.loadEnvFile();
}

async function bootstrap() {
  const env = loadEnv(process.env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.useBodyParser('json', { limit: '4mb' });
  app.enableShutdownHooks();
  await app.listen(env.PORT);
}
void bootstrap();

import { existsSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadEnv } from './core/config/env';

if (existsSync('.env')) {
  process.loadEnvFile();
}

async function bootstrap() {
  const env = loadEnv(process.env);
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(env.PORT);
}
void bootstrap();

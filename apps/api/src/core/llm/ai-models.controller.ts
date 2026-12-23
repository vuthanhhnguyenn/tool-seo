import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
} from '@nestjs/common';
import type { AiModelOptions } from '@seo/shared';
import { createHash, timingSafeEqual } from 'node:crypto';
import { ENV, type Env } from '../config/env';
import { AiSettingsService, type UsableProvider } from './ai-settings.service';

const digest = (value: string) => createHash('sha256').update(value).digest();

@Controller('ai-models')
export class AiModelsController {
  constructor(
    private readonly settings: AiSettingsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Names only: every user of the tool may pick a model. */
  @Get()
  async options(): Promise<AiModelOptions> {
    const providers = await this.settings.usableProviders();
    return {
      providers: providers.map(({ id, name, models }) => ({
        id,
        name,
        models,
      })),
    };
  }

  /**
   * For the writer service, keys included. The web proxy adds x-api-key for every
   * visitor but never sends x-internal-key, so a browser cannot read this.
   */
  @Get('internal')
  internal(
    @Headers('x-internal-key') key: string | undefined,
  ): Promise<UsableProvider[]> {
    if (!timingSafeEqual(digest(key ?? ''), digest(this.env.API_KEY)))
      throw new ForbiddenException('Chỉ dành cho dịch vụ nội bộ');
    return this.settings.usableProviders();
  }
}

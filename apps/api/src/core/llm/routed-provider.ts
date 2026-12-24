import { Injectable } from '@nestjs/common';
import { AiSettingsService, configKey } from './ai-settings.service';
import {
  LlmError,
  type LlmProvider,
  type LlmRequest,
  type LlmResponse,
  type ProviderConfig,
} from './llm.type';
import { OwnerModel } from './owner-model';
import { ProviderChain } from './provider-chain';
import { runModels } from './run-models';

/** Picks the models chosen for the step being run; a change on the admin page needs no restart. */
@Injectable()
export class RoutedProvider implements LlmProvider {
  private providers = new Map<string, LlmProvider>();
  private readonly chains = new Map<string, ProviderChain>();

  constructor(
    private readonly settings: AiSettingsService,
    private readonly owner: OwnerModel,
  ) {}

  async generate(req: LlmRequest): Promise<LlmResponse> {
    const claude = runModels()?.claude;
    if (claude) return this.owner.generate(claude, req);
    const configs = await this.settings.configsForTask(req.task);
    if (configs.length === 0)
      throw new LlmError(
        'HTTP',
        runModels()?.models?.length
          ? 'Model AI đã chọn không còn dùng được, hãy chọn model khác.'
          : 'Chưa có model AI nào dùng được. Thêm API key ở trang Quản trị AI.',
      );
    return this.chain(configs).generate(req);
  }

  private chain(configs: ProviderConfig[]): ProviderChain {
    const keys = configs.map(configKey);
    const id = keys.join('|');
    let chain = this.chains.get(id);
    if (!chain) {
      // Settings change rarely; starting over keeps old keys from piling up in memory.
      if (this.chains.size >= 50) {
        this.chains.clear();
        this.providers = new Map();
      }
      chain = new ProviderChain(
        configs.map((cfg, i) => {
          const provider =
            this.providers.get(keys[i]) ?? this.settings.providerFactory(cfg);
          this.providers.set(keys[i], provider);
          return provider;
        }),
      );
      this.chains.set(id, chain);
    }
    return chain;
  }
}

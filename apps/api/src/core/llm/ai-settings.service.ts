import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AI_DEFAULT_FEATURE,
  AI_FEATURES,
  type AiModelRef,
  type AiModelTestResult,
  type AiProviderDto,
  type AiProviderKind,
  type AiSettingsDto,
  type CreateAiProviderSchema,
  type UpdateAiProvider,
} from '@seo/shared';
import type { Db } from 'mongodb';
import type { z } from 'zod';
import { ENV, type Env } from '../config/env';
import { CORE } from '../db/collections';
import { MONGO } from '../db/mongo.module';
import { normalizeBaseUrl } from './base-url';
import { createProvider } from './create-provider';
import type { LlmProvider, ModelTier, ProviderConfig } from './llm.type';
import { builtinProviders } from './providers.config';
import { runModels } from './run-models';
import { open, seal } from './secret-box';

export const AI_SETTINGS_ID = 'ai_config';
const CACHE_MS = 15_000;
const HTTP_TIMEOUT_MS = 12_000;
const TEST_TIMEOUT_MS = 25_000;

/** For a built-in provider only the changed fields are stored. */
export type StoredProvider = {
  name?: string;
  kind?: AiProviderKind;
  baseUrl?: string;
  key?: string;
  models?: string[];
  enabled?: boolean;
  createdAt?: string;
  updatedBy: string | null;
  updatedAt: string;
};
type StoredSettings = {
  providers?: Record<string, StoredProvider>;
  routes?: Record<string, AiModelRef[]>;
};
export type AiSettingsDoc = { _id: string; value?: StoredSettings };

/** A provider that is on and has a key. Holds the key: never send it to a browser. */
export type UsableProvider = {
  id: string;
  name: string;
  kind: AiProviderKind;
  baseUrl: string;
  apiKey: string;
  models: string[];
};

type Resolved = {
  dto: AiProviderDto;
  cfg: ProviderConfig;
};

const allTiers = (model: string): Record<ModelTier, string> => ({
  write: model,
  lite: model,
  cluster: model,
  judge: model,
  plan: model,
});
const unique = (items: string[]) => [...new Set(items.filter(Boolean))];

/** AI providers and the model of each tool step: the environment first, then what the admin page saved over it. */
@Injectable()
export class AiSettingsService {
  /** Overridable in tests so no real provider is called. */
  fetchImpl: typeof fetch = (...args) => fetch(...args);
  providerFactory: (cfg: ProviderConfig) => LlmProvider = createProvider;
  private cache: { at: number; value: StoredSettings } | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(MONGO) private readonly db: Db,
  ) {}

  private get docs() {
    return this.db.collection<AiSettingsDoc>(CORE.settings);
  }

  private async stored(fresh = false): Promise<StoredSettings> {
    if (!fresh && this.cache && Date.now() - this.cache.at < CACHE_MS)
      return this.cache.value;
    const doc = await this.docs.findOne({ _id: AI_SETTINGS_ID });
    this.cache = { at: Date.now(), value: doc?.value ?? {} };
    return this.cache.value;
  }

  private resolve(settings: StoredSettings): Resolved[] {
    const saved = settings.providers ?? {};
    const builtins = builtinProviders(this.env).map((base) =>
      this.merge(base.name, base, saved[base.name]),
    );
    const names = new Set(builtins.map((b) => b.dto.id));
    const custom = Object.entries(saved)
      .filter(([id]) => !names.has(id))
      .sort(([, a], [, b]) =>
        (a.createdAt ?? '').localeCompare(b.createdAt ?? ''),
      )
      .map(([id, record]) => this.merge(id, null, record));
    return [...builtins, ...custom];
  }

  private merge(
    id: string,
    base: ProviderConfig | null,
    record: StoredProvider | undefined,
  ): Resolved {
    const opened = record?.key ? open(record.key, this.env.API_KEY) : null;
    const keyBroken = Boolean(record?.key) && opened === null;
    // A saved key that cannot be read must not silently fall back to another key.
    const apiKey = record?.key ? (opened ?? '') : (base?.apiKey.trim() ?? '');
    const kind = base?.kind ?? record?.kind ?? 'openai';
    const baseUrl = record?.baseUrl ?? base?.baseUrl ?? '';
    const models = unique([
      ...(record?.models ?? []),
      ...(base ? Object.values(base.models) : []),
    ]);
    return {
      cfg: {
        ...(base ?? {
          rpm: 30,
          // Many gateways drop response_format, and reasoning counts against the limit.
          ...(kind === 'openai' && {
            schemaInSystem: true,
            thinkingHeadroom: 3000,
          }),
        }),
        name: id,
        kind,
        baseUrl,
        apiKey,
        models: base?.models ?? allTiers(models[0] ?? ''),
      },
      dto: {
        id,
        name: record?.name ?? id,
        kind,
        baseUrl,
        enabled: record?.enabled ?? true,
        models,
        hasKey: apiKey !== '',
        // Too short a key would be mostly given away by its last characters.
        keyHint: apiKey.length >= 12 ? apiKey.slice(-4) : null,
        keySource: record?.key ? 'saved' : apiKey ? 'env' : 'none',
        keyBroken,
        builtin: base !== null,
        customized: record !== undefined,
        updatedBy: record?.updatedBy ?? null,
        updatedAt: record?.updatedAt ?? null,
      },
    };
  }

  async get(): Promise<AiSettingsDto> {
    const settings = await this.stored(true);
    return {
      providers: this.resolve(settings).map((p) => p.dto),
      routes: settings.routes ?? {},
    };
  }

  async usableProviders(): Promise<UsableProvider[]> {
    return this.resolve(await this.stored())
      .filter(({ dto }) => dto.enabled && dto.hasKey)
      .map(({ dto, cfg }) => ({
        id: dto.id,
        name: dto.name,
        kind: dto.kind,
        baseUrl: dto.baseUrl,
        apiKey: cfg.apiKey,
        models: dto.models,
      }));
  }

  private featureOf(task: string | undefined): string | undefined {
    return AI_FEATURES.find((f) => task && f.tasks.includes(task))?.id;
  }

  /** The models picked for this run; the comparing step has a list of its own. */
  private pickedFor(task: string | undefined): AiModelRef[] {
    const parallel =
      AI_FEATURES.find((f) => f.id === this.featureOf(task))?.mode ===
      'parallel';
    const picked = runModels();
    return (parallel ? picked?.reviewModels : picked?.models) ?? [];
  }

  async hasRoute(task: string): Promise<boolean> {
    if (this.pickedFor(task).length > 0) return true;
    const id = this.featureOf(task);
    return Boolean(id && (await this.stored()).routes?.[id]?.length);
  }

  /** The models for one tool step, best first. Empty when nothing usable is configured. */
  async configsForTask(task: string | undefined): Promise<ProviderConfig[]> {
    const settings = await this.stored();
    const usable = this.resolve(settings).filter(
      ({ dto }) => dto.enabled && dto.hasKey,
    );
    const feature = this.featureOf(task);
    const picked = this.pickedFor(task);
    const own = picked.length
      ? picked
      : (feature && settings.routes?.[feature]) || [];
    // The review compares providers, so one default model must not shrink it.
    const parallel =
      AI_FEATURES.find((f) => f.id === feature)?.mode === 'parallel';
    const refs = own.length
      ? own
      : parallel
        ? []
        : (settings.routes?.[AI_DEFAULT_FEATURE] ?? []);
    if (refs.length === 0)
      return usable.map((p) => p.cfg).filter((cfg) => cfg.models.lite !== '');

    const perProvider = new Map<string, number>();
    for (const ref of refs)
      perProvider.set(
        ref.providerId,
        (perProvider.get(ref.providerId) ?? 0) + 1,
      );
    return refs.flatMap((ref) => {
      const cfg = usable.find((p) => p.dto.id === ref.providerId)?.cfg;
      if (!cfg) return [];
      return [
        {
          ...cfg,
          // The review counts votes by name: two models of one provider are two voters.
          name:
            perProvider.get(ref.providerId)! > 1
              ? `${cfg.name}:${ref.model}`
              : cfg.name,
          models: allTiers(ref.model),
        },
      ];
    });
  }

  async create(
    input: z.output<typeof CreateAiProviderSchema>,
    user: string | null,
  ): Promise<AiSettingsDto> {
    const slug =
      input.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 30)
        .replace(/-+$/, '') || 'ai';
    // The random part keeps two providers with one name apart.
    const id = `${slug}-${randomBytes(3).toString('hex')}`;
    const at = new Date().toISOString();
    await this.write({
      [`value.providers.${id}`]: {
        name: input.name,
        kind: input.kind,
        baseUrl: normalizeBaseUrl(input.kind, input.baseUrl),
        key: seal(input.apiKey, this.env.API_KEY),
        models: unique(input.models),
        enabled: true,
        createdAt: at,
        updatedAt: at,
        updatedBy: user,
      } satisfies StoredProvider,
    });
    return this.get();
  }

  async update(
    id: string,
    input: UpdateAiProvider,
    user: string | null,
  ): Promise<AiSettingsDto> {
    const { dto } = await this.provider(id);
    const path = `value.providers.${id}`;
    const set: Record<string, unknown> = {};
    if (input.name !== undefined) set[`${path}.name`] = input.name;
    if (input.enabled !== undefined) set[`${path}.enabled`] = input.enabled;
    if (input.models !== undefined)
      set[`${path}.models`] = unique(input.models);
    if (input.baseUrl !== undefined) {
      const next = normalizeBaseUrl(dto.kind, input.baseUrl);
      // Otherwise pointing a provider at another server would hand that server the saved key.
      if (
        dto.hasKey &&
        input.apiKey === undefined &&
        new URL(next).origin !== new URL(dto.baseUrl).origin
      )
        throw new BadRequestException(
          'Đổi sang máy chủ khác thì cần nhập lại API key',
        );
      set[`${path}.baseUrl`] = next;
    }
    if (input.apiKey !== undefined) {
      set[`${path}.key`] = seal(input.apiKey, this.env.API_KEY);
      // The writer reads this record without knowing the API's environment.
      set[`${path}.kind`] = dto.kind;
      set[`${path}.baseUrl`] ??= dto.baseUrl;
    }
    set[`${path}.updatedAt`] = new Date().toISOString();
    set[`${path}.updatedBy`] = user;
    await this.write(set);
    return this.get();
  }

  /** Deletes an added provider; a built-in one goes back to its environment values. */
  async remove(id: string): Promise<AiSettingsDto> {
    const { dto } = await this.provider(id);
    const routes = (await this.stored(true)).routes ?? {};
    const set: Record<string, unknown> = {};
    for (const [feature, refs] of Object.entries(routes))
      if (!dto.builtin)
        if (refs.some((r) => r.providerId === id))
          set[`value.routes.${feature}`] = refs.filter(
            (r) => r.providerId !== id,
          );
    await this.docs.updateOne(
      { _id: AI_SETTINGS_ID },
      {
        $unset: { [`value.providers.${id}`]: '' },
        ...(Object.keys(set).length > 0 && { $set: set }),
      },
    );
    this.cache = null;
    return this.get();
  }

  async setRoute(feature: string, refs: AiModelRef[]): Promise<AiSettingsDto> {
    const known = AI_FEATURES.find((f) => f.id === feature);
    if (!known) throw new NotFoundException(`Không có chức năng ${feature}`);
    if (known.mode === 'single' && refs.length > 1)
      throw new BadRequestException(`${known.label} chỉ dùng được một model`);
    if (
      new Set(refs.map((r) => `${r.providerId}\n${r.model}`)).size < refs.length
    )
      throw new BadRequestException('Một model đang được chọn hai lần');
    const providers = this.resolve(await this.stored(true));
    for (const ref of refs) {
      const found = providers.find((p) => p.dto.id === ref.providerId);
      if (!found)
        throw new BadRequestException(
          `Không có nhà cung cấp ${ref.providerId}`,
        );
    }
    await this.write({ [`value.routes.${feature}`]: refs });
    return this.get();
  }

  async listModels(id: string): Promise<string[]> {
    const { cfg } = await this.withKey(id);
    const url =
      cfg.kind === 'anthropic'
        ? `${cfg.baseUrl}/v1/models?limit=1000`
        : `${cfg.baseUrl}/models`;
    let body: unknown;
    try {
      const res = await this.fetchImpl(url, {
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          ...(cfg.kind === 'anthropic' && {
            'x-api-key': cfg.apiKey,
            'anthropic-version': '2023-06-01',
          }),
        },
        // Following a redirect could carry the key to another server.
        redirect: 'error',
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      body = await res.json();
    } catch (error) {
      const status = /^HTTP \d+$/.exec(
        error instanceof Error ? error.message : '',
      );
      throw new BadRequestException(
        `Không tải được danh sách model${status ? ` (${status[0]})` : ''}. Bạn vẫn có thể gõ tên model.`,
      );
    }
    const data = (body as { data?: unknown } | null)?.data;
    const models = (Array.isArray(data) ? data : [])
      .map((m) => (m as { id?: unknown } | null)?.id)
      .filter((m): m is string => typeof m === 'string' && m.length <= 200)
      // Gemini lists "models/x" but is called with "x".
      .map((m) => m.replace(/^models\//, ''));
    if (models.length === 0)
      throw new BadRequestException(
        'Nhà cung cấp không trả về model nào. Bạn vẫn có thể gõ tên model.',
      );
    return unique(models).sort().slice(0, 500);
  }

  /** One small real call, through the same code the tool uses. */
  async test(id: string, model: string): Promise<AiModelTestResult> {
    const { cfg } = await this.withKey(id);
    const started = Date.now();
    try {
      const answer = await this.providerFactory({
        ...cfg,
        models: allTiers(model),
      }).generate({
        tier: 'lite',
        system: 'Chỉ trả JSON đúng schema.',
        prompt: 'Trả về {"ok": true}.',
        schemaName: 'kiem_tra',
        jsonSchema: {
          type: 'object',
          properties: { ok: { type: 'boolean' } },
          required: ['ok'],
          additionalProperties: false,
        },
        temperature: 0,
        maxOutputTokens: 200,
        timeoutMs: TEST_TIMEOUT_MS,
      });
      return {
        ok: true,
        durationMs: Date.now() - started,
        message: `Model trả lời được (${answer.model})`,
      };
    } catch (error) {
      return {
        ok: false,
        durationMs: Date.now() - started,
        message: error instanceof Error ? error.message : 'Lỗi không xác định',
      };
    }
  }

  private async provider(id: string): Promise<Resolved> {
    const found = this.resolve(await this.stored(true)).find(
      (p) => p.dto.id === id,
    );
    if (!found) throw new NotFoundException(`Không có nhà cung cấp ${id}`);
    return found;
  }

  private async withKey(id: string): Promise<Resolved> {
    const found = await this.provider(id);
    if (!found.dto.hasKey)
      throw new BadRequestException('Nhà cung cấp này chưa có API key');
    return found;
  }

  private async write(set: Record<string, unknown>): Promise<void> {
    await this.docs.updateOne(
      { _id: AI_SETTINGS_ID },
      { $set: set },
      { upsert: true },
    );
    this.cache = null;
  }
}

/** Same settings, same instance: its rate limits must survive between calls. */
export const configKey = (cfg: ProviderConfig): string =>
  createHash('sha256').update(JSON.stringify(cfg)).digest('hex');

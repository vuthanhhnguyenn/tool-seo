import { z } from 'zod';

const envSchema = z
  .object({
    PORT: z.coerce.number().int().default(4000),
    API_KEY: z.string().min(32),
    AUTH_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    AUTH_SECRET: z
      .string()
      .default('')
      .refine(
        (value) => value === '' || value.length >= 32,
        'AUTH_SECRET must be at least 32 characters',
      ),
    // Password of the AI settings page. Empty = the page stays locked.
    ADMIN_PASSWORD: z
      .string()
      .default('')
      .refine(
        (value) => value === '' || value.length >= 12,
        'ADMIN_PASSWORD must be at least 12 characters',
      ),
    // Plugin "Trợ lý riêng" (src/plugins/claude-cli). Its own password: the page spends the
    // owner's Claude subscription, so it is not shared with the AI settings page. Empty = locked.
    CLAUDE_CLI_PASSWORD: z
      .string()
      .default('')
      .refine(
        (value) => value === '' || value.length >= 12,
        'CLAUDE_CLI_PASSWORD must be at least 12 characters',
      ),
    // Full path of the claude program when it is not on PATH.
    CLAUDE_CLI_PATH: z.string().default(''),
    MONGODB_URI: z
      .string({
        error: 'MONGODB_URI is required (MongoDB Atlas connection string)',
      })
      .min(1, 'MONGODB_URI is required (MongoDB Atlas connection string)'),
    MONGODB_DB: z.string().default('seo'),
    REDIS_URL: z.string().default('redis://localhost:6379'),
    // AI providers, tried in order: Groq, then OpenRouter. Empty key = provider skipped.
    SITE_URL: z.string().default('https://hupuna.com'),
    // Where people open this tool, so Claude can hand out links that work.
    WEB_URL: z
      .url()
      .default('https://tool-seo-web.vercel.app')
      .transform((url) => url.replace(/\/+$/, '')),
    // Optional newline-separated Hupuna page URLs for offline sitemap input.
    CATALOG_SITEMAP_URLS: z.string().default(''),
    // Read key of the site's product API plugin (sp-api/v1). Set = products come from
    // it and the sitemap is no longer read; empty = public WooCommerce Store API + sitemap.
    SITE_PRODUCT_API_KEY: z.string().default(''),
    // Python service for stage C (outline and article writing).
    WRITER_URL: z.string().default('http://127.0.0.1:4100'),
    WRITING_BATCH_MOCK_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    WRITING_BATCH_LIVE_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    WRITING_BATCH_MAX_TOPICS: z.coerce.number().int().min(1).max(20).default(10),
    WRITING_BATCH_PRICING_JSON: z.string().default(''),
    GEEKFLARE_API_KEY: z.string().default(''),
    // Other SERP providers, tried before Geekflare. Empty key = skipped.
    SERPER_API_KEY: z.string().default(''),
    // Per-run cap for paid autocomplete fallback. Zero keeps it disabled until quota is confirmed.
    SERPER_AUTOCOMPLETE_CREDIT_BUDGET: z
      .coerce.number()
      .int()
      .min(0)
      .max(10)
      .default(0),
    // Photo libraries for articles. Empty key = library skipped; Openverse also works without one.
    PEXELS_API_KEY: z.string().trim().default(''),
    PIXABAY_API_KEY: z.string().trim().default(''),
    OPENVERSE_CLIENT_ID: z.string().trim().default(''),
    OPENVERSE_CLIENT_SECRET: z.string().trim().default(''),
    BRIGHTDATA_API_KEY: z.string().default(''),
    BRIGHTDATA_ZONE: z.string().default(''),
    DATAFORSEO_LOGIN: z.string().default(''),
    DATAFORSEO_PASSWORD: z.string().default(''),
    // Free keyword ideas over MCP. Empty = not used.
    KEYWORDTOOL_MCP_URL: z.string().default(''),
    // OpenCode Go: the first provider tried. Empty key = skipped.
    OPENCODE_API_KEY: z.string().default(''),
    OPENCODE_BASE_URL: z.string().default('https://opencode.ai/zen/go/v1'),
    OPENCODE_9ROUTER_EFFORT: z.enum(['low', 'medium', 'high']).optional(),
    // cluster and judge tiers: few calls that need judgement.
    OPENCODE_MODEL_REASONING: z.string().default('claude-haiku-5-5'),
    // plan tier: groups and edits the keyword clusters, thinking off.
    OPENCODE_MODEL_PLAN: z.string().default('qwen3.8-max'),
    // lite and write tiers: many simple calls, run with thinking off.
    OPENCODE_MODEL_TEXT: z.string().default('deepseek-v4.1-flash'),
    CLAUDE_API: z.string().default(''),
    CLAUDE_BASE_URL: z.string().default('https://hhtechapi.com'),
    CLAUDE_MODEL_WRITE: z.string().default('claude-haiku-5-5'),
    CLAUDE_MODEL_LITE: z.string().default('claude-haiku-5-5'),
    CLAUDE_MODEL_CLUSTER: z.string().default('claude-sonnet-5-5'),
    CLAUDE_MODEL_JUDGE: z.string().default('claude-sonnet-5-5'),
    GEMINI_API_KEY: z.string().default(''),
    GEMINI_MODEL_WRITE: z.string().default('gemini-2.5-flash'),
    GEMINI_MODEL_LITE: z.string().default('gemini-2.5-flash'),
    GROQ_API_KEY: z.string().default(''),
    OPENROUTER_API_KEY: z.string().default(''),
    GROQ_MODEL_WRITE: z.string().default('openai/gpt-oss-120b'),
    GROQ_MODEL_LITE: z.string().default('openai/gpt-oss-120b'),
    OPENROUTER_MODEL_WRITE: z
      .string()
      .default('nvidia/nemotron-3.5-super-vl:free'),
    OPENROUTER_MODEL_LITE: z
      .string()
      .default('nvidia/nemotron-3.5-super-vl:free'),
  })
  .superRefine((value, context) => {
    if (value.AUTH_ENABLED && value.AUTH_SECRET === '') {
      context.addIssue({
        code: 'custom',
        path: ['AUTH_SECRET'],
        message: 'AUTH_SECRET is required when AUTH_ENABLED=true',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export const ENV = 'ENV';

export function loadEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment variables: ${details}`);
  }

  return result.data;
}

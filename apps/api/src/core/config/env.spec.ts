import { loadEnv } from './env';

const key = 'k'.repeat(32);

describe('loadEnv', () => {
  it('applies defaults', () => {
    expect(loadEnv({ API_KEY: key, MONGODB_URI: 'mongodb://test' })).toEqual({
      PORT: 4000,
      API_KEY: key,
      ADMIN_PASSWORD: '',
      CLAUDE_CLI_PASSWORD: '',
      CLAUDE_CLI_PATH: '',
      AUTH_ENABLED: false,
      AUTH_SECRET: '',
      MONGODB_URI: 'mongodb://test',
      MONGODB_DB: 'seo',
      REDIS_URL: 'redis://localhost:6379',
      SITE_URL: 'https://hupuna.com',
      WEB_URL: 'https://tool-seo-web.vercel.app',
      CATALOG_SITEMAP_URLS: '',
      SITE_PRODUCT_API_KEY: '',
      GEEKFLARE_API_KEY: '',
      PEXELS_API_KEY: '',
      PIXABAY_API_KEY: '',
      OPENVERSE_CLIENT_ID: '',
      OPENVERSE_CLIENT_SECRET: '',
      SERPER_API_KEY: '',
      SERPER_AUTOCOMPLETE_CREDIT_BUDGET: 0,
      BRIGHTDATA_API_KEY: '',
      BRIGHTDATA_ZONE: '',
      DATAFORSEO_LOGIN: '',
      DATAFORSEO_PASSWORD: '',
      KEYWORDTOOL_MCP_URL: '',
      OPENCODE_API_KEY: '',
      OPENCODE_BASE_URL: 'https://opencode.ai/zen/go/v1',
      OPENCODE_MODEL_REASONING: 'claude-haiku-5-5',
      OPENCODE_MODEL_PLAN: 'qwen3.8-max',
      OPENCODE_MODEL_TEXT: 'deepseek-v4.1-flash',
      CLAUDE_API: '',
      CLAUDE_BASE_URL: 'https://hhtechapi.com',
      CLAUDE_MODEL_WRITE: 'claude-haiku-5-5',
      CLAUDE_MODEL_LITE: 'claude-haiku-5-5',
      CLAUDE_MODEL_CLUSTER: 'claude-sonnet-5-5',
      CLAUDE_MODEL_JUDGE: 'claude-sonnet-5-5',
      WRITER_URL: 'http://127.0.0.1:4100',
      WRITING_BATCH_MOCK_ENABLED: false,
      WRITING_BATCH_LIVE_ENABLED: false,
      WRITING_BATCH_PRICING_JSON: '',
      WRITING_BATCH_MAX_TOPICS: 10,
      GEMINI_API_KEY: '',
      GEMINI_MODEL_WRITE: 'gemini-2.5-flash',
      GEMINI_MODEL_LITE: 'gemini-2.5-flash',
      GROQ_API_KEY: '',
      OPENROUTER_API_KEY: '',
      GROQ_MODEL_WRITE: 'openai/gpt-oss-120b',
      GROQ_MODEL_LITE: 'openai/gpt-oss-120b',
      OPENROUTER_MODEL_WRITE: 'nvidia/nemotron-3.5-super-vl:free',
      OPENROUTER_MODEL_LITE: 'nvidia/nemotron-3.5-super-vl:free',
    });
  });

  it('keeps mock batch execution disabled unless explicitly enabled', () => {
    expect(loadEnv({ API_KEY: key, MONGODB_URI: 'mongodb://test' }).WRITING_BATCH_MOCK_ENABLED).toBe(false);
    expect(loadEnv({
      API_KEY: key,
      MONGODB_URI: 'mongodb://test',
      WRITING_BATCH_MOCK_ENABLED: 'true',
    }).WRITING_BATCH_MOCK_ENABLED).toBe(true);
  });

  it('throws naming API_KEY when missing', () => {
    expect(() => loadEnv({})).toThrow(/API_KEY/);
  });

  it('throws when API_KEY shorter than 32', () => {
    expect(() => loadEnv({ API_KEY: 'short' })).toThrow(/API_KEY/);
  });

  it('requires a secret when authentication is enabled', () => {
    expect(() =>
      loadEnv({
        API_KEY: key,
        AUTH_ENABLED: 'true',
        MONGODB_URI: 'mongodb://test',
      }),
    ).toThrow(/AUTH_SECRET/);
  });

  it('missing MONGODB_URI throws a readable error', () => {
    expect(() => loadEnv({ API_KEY: key })).toThrow(/MONGODB_URI is required/);
  });
});

import { join } from 'node:path';
import { cliEnv, findCli } from './cli-env';

describe('cliEnv', () => {
  it('drops API keys, other endpoints and the secrets of the API', () => {
    const env = cliEnv({
      PATH: '/bin',
      Path: 'C:\\bin',
      https_proxy: 'http://proxy',
      CLAUDE_CONFIG_DIR: '/data/claude',
      ANTHROPIC_API_KEY: 'x',
      ANTHROPIC_AUTH_TOKEN: 'x',
      ANTHROPIC_BASE_URL: 'x',
      CLAUDE_CODE_USE_BEDROCK: '1',
      CLAUDE_API: 'x',
      API_KEY: 'x',
      MONGODB_URI: 'x',
      CLAUDE_CLI_PASSWORD: 'x',
      NODE_OPTIONS: 'x',
    });
    expect(Object.keys(env).sort()).toEqual(
      ['CLAUDE_CONFIG_DIR', 'PATH', 'Path', 'https_proxy'].sort(),
    );
  });
});

describe('the sign-in token', () => {
  it('passes a trimmed token and drops a blank one', () => {
    expect(cliEnv({ CLAUDE_CODE_OAUTH_TOKEN: ' abc\n' })).toEqual({
      CLAUDE_CODE_OAUTH_TOKEN: 'abc',
    });
    expect(cliEnv({ CLAUDE_CODE_OAUTH_TOKEN: ' ' })).toEqual({});
  });
});

describe('findCli', () => {
  const on = (files: string[]) => (path: string) => files.includes(path);

  it('looks on PATH, then in the folder of the native installer', () => {
    const env = { PATH: '/a:/b', HOME: '/home/u' };
    expect(findCli('', env, 'linux', on(['/b/claude']))).toBe('/b/claude');
    expect(findCli('', env, 'linux', on(['/home/u/.local/bin/claude']))).toBe(
      '/home/u/.local/bin/claude',
    );
    expect(findCli('', env, 'linux', on([]))).toBeNull();
  });

  it('uses the configured path only when it exists', () => {
    expect(findCli('/x/claude', {}, 'linux', on(['/x/claude']))).toBe(
      '/x/claude',
    );
    expect(
      findCli('/x/claude', { PATH: '/a' }, 'linux', on(['/a/claude'])),
    ).toBeNull();
  });

  it('starts the real program behind the npm wrapper on Windows', () => {
    const exe = join(
      '/npm',
      'node_modules/@anthropic-ai/claude-code/bin/claude.exe',
    );
    const wrapper = join('/npm', 'claude.cmd');
    expect(findCli('', { Path: '/npm' }, 'win32', on([wrapper, exe]))).toBe(
      exe,
    );
    expect(findCli('', { Path: '/npm' }, 'win32', on([wrapper]))).toBeNull();
  });
});

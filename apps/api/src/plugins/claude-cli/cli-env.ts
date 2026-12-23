import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

const TOKEN = 'CLAUDE_CODE_OAUTH_TOKEN';

/**
 * Only these variables reach the CLI. Everything else stays out: an ANTHROPIC_API_KEY would
 * silently replace the subscription login in `claude -p`, and the API's own secrets
 * (MongoDB, provider keys) are none of its business.
 */
const ALLOWED = new Set([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'TZ',
  'TMPDIR',
  'TMP',
  'TEMP',
  'XDG_CONFIG_HOME',
  // Where the CLI keeps its own login; the plugin never reads that folder.
  'CLAUDE_CONFIG_DIR',
  // Set by the owner from `claude setup-token` when the machine has no browser login.
  TOKEN,
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  // Windows
  'SYSTEMROOT',
  'SYSTEMDRIVE',
  'WINDIR',
  'COMSPEC',
  'PATHEXT',
  'USERPROFILE',
  'USERNAME',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMDATA',
  'PROGRAMFILES',
]);

export function cliEnv(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(source).filter(([name]) => ALLOWED.has(name.toUpperCase())),
  );
  // A blank line in .env must not hide the login made with `claude auth login`.
  const token = env[TOKEN]?.trim();
  if (token) env[TOKEN] = token;
  else delete env[TOKEN];
  return env;
}

export const usesToken = (source: NodeJS.ProcessEnv): boolean =>
  Boolean(source[TOKEN]?.trim());

/** A long token copied from a terminal often keeps the line break of the screen. */
export const tokenIsBroken = (source: NodeJS.ProcessEnv): boolean =>
  /\s/.test(source[TOKEN]?.trim() ?? '');

/**
 * Finds the claude program. On Windows npm installs a claude.cmd wrapper that cannot start
 * without a shell, so the real claude.exe next to it is used.
 */
export function findCli(
  configured: string,
  source: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): string | null {
  const windows = platform === 'win32';
  const real = (path: string) =>
    windows && /\.(cmd|ps1)$/i.test(path)
      ? join(
          dirname(path),
          'node_modules/@anthropic-ai/claude-code/bin/claude.exe',
        )
      : path;
  if (configured) return exists(real(configured)) ? real(configured) : null;

  const pathValue =
    Object.entries(source).find(
      ([name]) => name.toUpperCase() === 'PATH',
    )?.[1] ?? '';
  const home = (windows ? source.USERPROFILE : source.HOME) ?? '';
  // The native installer puts the program here, often missing from a service's PATH.
  const folders = [
    ...pathValue.split(
      platform === process.platform ? delimiter : windows ? ';' : ':',
    ),
    ...(home ? [join(home, '.local', 'bin')] : []),
  ].filter(Boolean);
  for (const folder of folders)
    for (const name of windows ? ['claude.exe', 'claude.cmd'] : ['claude']) {
      const file = join(folder, name);
      if (exists(file) && exists(real(file))) return real(file);
    }
  return null;
}

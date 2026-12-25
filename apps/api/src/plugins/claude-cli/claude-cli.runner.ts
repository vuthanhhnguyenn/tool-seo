import { Inject, Injectable } from '@nestjs/common';
import {
  CLAUDE_MODELS,
  type ClaudeModel,
  type ClaudeStatus,
} from '@seo/shared';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { ENV, type Env } from '../../core/config/env';
import { cliEnv, findCli, tokenIsBroken, usesToken } from './cli-env';
import { messageLine, type CliImage } from './cli-image';
import { errorEvent, readCliLine, type CliEvent } from './cli-output';

const STATUS_TTL_MS = 30_000;
const COMMAND_TIMEOUT_MS = 10_000;
/** A run that lasts longer is stuck. */
const RUN_TIMEOUT_MS = 15 * 60_000;
const TOKEN_BROKEN =
  'CLAUDE_CODE_OAUTH_TOKEN bị ngắt dòng hoặc có khoảng trắng. Chép lại token thành một dòng liền rồi khởi động lại API.';
const TOKEN_REJECTED =
  'Claude không nhận token trong CLAUDE_CODE_OAUTH_TOKEN: token sai, đã hết hạn hoặc bị thu hồi. Chạy "claude setup-token" để tạo token mới, thay vào cấu hình API rồi khởi động lại API.';

const RUN_KEY = 'SEO_TOOL_RUN_KEY';

/** The functions of the tool are served on this machine: a proxy must not get those calls. */
const withLocal = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  ...env,
  NO_PROXY: [env.NO_PROXY, '127.0.0.1'].filter(Boolean).join(','),
});

export type RunInput = {
  prompt: string;
  images?: CliImage[];
  systemPrompt: string;
  model: ClaudeModel;
  web: boolean;
  /** Null: one answer that is not kept. */
  sessionId: string | null;
  /** Continue the session instead of starting it. */
  resume: boolean;
  signal: AbortSignal;
  /** How much Claude thinks before answering; the model's own default when absent. */
  effort?: ClaudeEffort;
  /** The functions of the tool this run may use; null for none. */
  tools: { url: string; token: string } | null;
};

/** Short, mechanical answers do not need the default amount of thinking. */
export const CLAUDE_EFFORTS = ['low', 'medium', 'high'] as const;
export type ClaudeEffort = (typeof CLAUDE_EFFORTS)[number];

/** Full names: a bare "opus" would follow the newest Opus. */
const cliModel = (id: ClaudeModel) =>
  CLAUDE_MODELS.find((m) => m.id === id)!.cli;

/** The only place that starts Claude Code. It runs the program as published and never touches its login files. */
@Injectable()
export class ClaudeCliRunner {
  private cached: { at: number; value: Omit<ClaudeStatus, 'active'> } | null =
    null;
  /** `claude auth status` accepts any token, so a refusal is only known from a real question. */
  private tokenRejected = false;

  constructor(@Inject(ENV) private readonly env: Env) {}

  async status(fresh = false): Promise<Omit<ClaudeStatus, 'active'>> {
    if (!fresh && this.cached && Date.now() - this.cached.at < STATUS_TTL_MS)
      return this.cached.value;
    if (fresh) this.tokenRejected = false;
    const value = await this.readStatus();
    this.cached = { at: Date.now(), value };
    return value;
  }

  private async readStatus(): Promise<Omit<ClaudeStatus, 'active'>> {
    const missing = {
      installed: false,
      version: null,
      signedIn: false,
      method: null,
      account: null,
      plan: null,
    };
    const version = (await this.command(['--version'])).match(
      /\d+\.\d+\.\d+/,
    )?.[0];
    if (!version)
      return {
        ...missing,
        problem:
          'Máy chạy API chưa cài Claude Code, hoặc lệnh claude không chạy được.',
      };
    let auth: Record<string, unknown> = {};
    try {
      auth = JSON.parse(await this.command(['auth', 'status'])) as typeof auth;
    } catch {
      /* unreadable: treated as signed out */
    }
    const text = (key: string) =>
      typeof auth[key] === 'string' && auth[key] ? auth[key] : null;
    const method = text('authMethod');
    // Console and API key logins bill per token: the owner asked for the Claude account only.
    const accepted =
      auth.loggedIn === true &&
      (method === 'claude.ai' || method === 'oauth_token');
    const tokenProblem = !usesToken(process.env)
      ? null
      : tokenIsBroken(process.env)
        ? TOKEN_BROKEN
        : this.tokenRejected
          ? TOKEN_REJECTED
          : null;
    const signedIn = accepted && !tokenProblem;
    return {
      installed: true,
      version,
      signedIn,
      method: !signedIn ? null : method === 'oauth_token' ? 'token' : 'login',
      account: signedIn ? text('email') : null,
      plan: signedIn ? text('subscriptionType') : null,
      problem: signedIn
        ? null
        : (tokenProblem ??
          (auth.loggedIn === true
            ? 'Claude Code đang đăng nhập bằng API key. Đăng xuất rồi đăng nhập lại bằng tài khoản Claude.'
            : 'Claude Code chưa đăng nhập tài khoản Claude.')),
    };
  }

  /** Output of a short command; empty when the program is missing. Signed out exits with 1 but still prints JSON. */
  private async command(args: string[]): Promise<string> {
    const program = findCli(this.env.CLAUDE_CLI_PATH, process.env);
    if (!program) return '';
    return new Promise((resolve) => {
      let out = '';
      const child = spawn(program, args, {
        env: cliEnv(process.env),
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: COMMAND_TIMEOUT_MS,
        windowsHide: true,
      });
      child.stdout.setEncoding('utf8').on('data', (part: string) => {
        out += part;
      });
      child.on('error', () => resolve(''));
      child.on('close', () => resolve(out));
    });
  }

  /** Runs one turn. Resolves with the final event; an aborted run resolves with null. */
  async run(
    input: RunInput,
    onEvent: (event: Exclude<CliEvent, { type: 'result' | 'error' }>) => void,
  ): Promise<Extract<CliEvent, { type: 'result' | 'error' }> | null> {
    const program = findCli(this.env.CLAUDE_CLI_PATH, process.env);
    if (!program) return errorEvent('không tìm thấy lệnh claude');
    // An empty folder: no project files, settings or CLAUDE.md for the CLI to pick up.
    const cwd = join(tmpdir(), 'hupuna-claude-cli');
    await mkdir(cwd, { recursive: true });
    if (input.signal.aborted) return null;

    // A file: one argument has a size limit on Linux and would show in the process list.
    const systemFile = join(
      tmpdir(),
      `hupuna-claude-system-${randomUUID()}.md`,
    );
    await writeFile(systemFile, input.systemPrompt, { mode: 0o600 });

    // ToolSearch only lets Claude Code load the tool's functions when needed instead of all at once.
    const builtin = [
      ...(input.web ? ['WebSearch', 'WebFetch'] : []),
      ...(input.tools ? ['ToolSearch'] : []),
    ];
    const servers = input.tools && {
      seo: {
        type: 'http',
        url: input.tools.url,
        // Claude Code fills in the variable, so the key never shows in the process list.
        headers: { Authorization: `Bearer \${${RUN_KEY}}` },
        timeout: RUN_TIMEOUT_MS,
      },
    };
    const allowed = [...builtin, ...(servers ? ['mcp__seo'] : [])];
    const images = input.images ?? [];
    const args = [
      '-p',
      ...(images.length > 0 ? ['--input-format', 'stream-json'] : []),
      ...['--output-format', 'stream-json'],
      '--verbose',
      '--include-partial-messages',
      ...['--model', cliModel(input.model)],
      ...['--system-prompt-file', systemFile],
      ...(input.effort ? ['--effort', input.effort] : []),
      // No shell and no file tools; anything not listed is refused.
      ...['--tools', builtin.join(',')],
      // Nobody is there to answer a permission question, so what is not allowed here is refused.
      ...(allowed.length > 0 ? ['--allowedTools', allowed.join(',')] : []),
      ...(servers
        ? ['--mcp-config', JSON.stringify({ mcpServers: servers })]
        : []),
      ...['--permission-mode', 'dontAsk'],
      ...['--setting-sources', ''],
      '--strict-mcp-config',
      '--disable-slash-commands',
      ...(input.sessionId
        ? [input.resume ? '--resume' : '--session-id', input.sessionId]
        : ['--no-session-persistence']),
    ];

    const outcome = new Promise<Extract<
      CliEvent,
      { type: 'result' | 'error' }
    > | null>((resolve) => {
      let last: Extract<CliEvent, { type: 'result' | 'error' }> | null = null;
      let stderr = '';
      let timedOut = false;
      const child = spawn(program, args, {
        cwd,
        env: {
          ...withLocal(cliEnv(process.env)),
          ...(input.tools && { [RUN_KEY]: input.tools.token }),
        },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      const stop = () => {
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 5_000).unref();
      };
      const timer = setTimeout(() => {
        timedOut = true;
        stop();
      }, RUN_TIMEOUT_MS);
      input.signal.addEventListener('abort', stop, { once: true });
      const finish = (
        event: Extract<CliEvent, { type: 'result' | 'error' }> | null,
      ) => {
        clearTimeout(timer);
        input.signal.removeEventListener('abort', stop);
        if (
          event?.type === 'error' &&
          event.code === 'auth' &&
          usesToken(process.env)
        ) {
          this.tokenRejected = true;
          this.cached = null;
          resolve({ ...event, message: TOKEN_REJECTED });
        } else resolve(event);
      };

      createInterface({ input: child.stdout }).on('line', (line) => {
        const event = readCliLine(line);
        if (!event) return;
        if (event.type === 'result' || event.type === 'error') last = event;
        else onEvent(event);
      });
      child.stderr.setEncoding('utf8').on('data', (part: string) => {
        stderr = (stderr + part).slice(-2_000);
      });
      child.on('error', (error) => finish(errorEvent(error.message)));
      child.on('close', () => {
        if (input.signal.aborted) finish(null);
        else if (timedOut)
          finish(errorEvent('chạy quá 15 phút nên đã bị dừng'));
        else finish(last ?? errorEvent(stderr.trim()));
      });
      // The prompt goes through stdin: no length limit and it never shows in the process list.
      child.stdin.on('error', () => undefined);
      child.stdin.end(
        images.length > 0 ? messageLine(input.prompt, images) : input.prompt,
      );
    });
    return outcome.finally(() => rm(systemFile, { force: true }));
  }
}

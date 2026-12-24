import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { ClaudeAsk } from '@seo/shared';
import { randomBytes } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { PermissionStore } from '../permission.store';
import { SkillStore } from '../skill.store';
import type { StepEnd } from '../trail';
import { ACTIONS, type Action } from './actions';
import { fitResult } from './fit-result';
import { outcomeOf, subjectOf } from './step-detail';
import {
  imageContent,
  inputOf,
  ToolError,
  ToolRunner,
  type ToolContent,
  type ToolContext,
} from './tool-runner';

const MAX_BODY = 2_000_000;
const PROTOCOL = '2025-06-18';

type Session = Omit<ToolContext, 'granted'> & {
  threadId: string;
  /** The question being answered: a yes can only come with a later one. */
  questionId: string;
  /** Shows a step as running; the returned function says how it ended. */
  begin: (title: string, detail?: string) => (end: StepEnd) => void;
  onAsk: (ask: ClaudeAsk) => void;
};
type Rpc = { id?: string | number; method?: string; params?: unknown };
type ToolResult = {
  content: ToolContent[];
  isError?: boolean;
};

const RISK_NOTE = {
  read: '',
  write: '',
  paid: ' Tốn tiền API hoặc điểm tra cứu của công ty: chỉ gọi khi người dùng yêu cầu việc này.',
  danger: ' Không hoàn tác được: phải được người dùng đồng ý trước.',
} as const;

const SkillRead = z.object({
  name: z.string(),
  file: z.string().default('SKILL.md'),
});
const PermissionRequest = z.object({ ids: z.array(z.string()).min(1).max(20) });
/** Always there: none of them changes anything. */
const OWN_TOOLS = [
  {
    name: 'skill_read',
    description:
      'Đọc một skill (hướng dẫn cách làm). Gọi trước khi làm việc mà mô tả của skill nhắc tới. Bỏ trống file để đọc SKILL.md; SKILL.md nói khi nào cần đọc tài liệu khác.',
    inputSchema: schemaOf(SkillRead),
  },
  {
    name: 'permissions_list',
    description:
      'Xem mọi chức năng của tool và chức năng nào người dùng đã cho phép. Gọi khi không thấy công cụ cho việc được nhờ.',
    inputSchema: schemaOf(z.object({})),
  },
  {
    name: 'permissions_request',
    description:
      'Xin người dùng bật chức năng đang tắt mà việc được nhờ cần tới. ids lấy từ permissions_list. Người dùng thấy nút bật ngay dưới câu trả lời.',
    inputSchema: schemaOf(PermissionRequest),
  },
].map((tool) => ({ ...tool, _meta: { 'anthropic/alwaysLoad': true } }));

/**
 * Gives Claude Code the functions the owner allowed, over MCP. It listens on this machine only,
 * and each run gets a key of its own that stops working when the run ends.
 */
@Injectable()
export class ToolServer implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(ToolServer.name);
  private readonly sessions = new Map<string, Session>();
  /** Irreversible calls waiting for a yes: thread and call, with the question they were first made in. */
  private readonly waiting = new Map<string, string>();
  private server: Server | null = null;

  constructor(
    private readonly permissions: PermissionStore,
    private readonly skills: SkillStore,
    private readonly runner: ToolRunner,
  ) {}

  async onModuleInit(): Promise<void> {
    const server = createServer((req, res) => void this.handle(req, res));
    // Some functions take minutes before the first byte.
    server.requestTimeout = 0;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    this.server = server;
  }

  async onModuleDestroy(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise((resolve) =>
      this.server ? this.server.close(resolve) : resolve(null),
    );
  }

  open(session: Session): { url: string; token: string; close: () => void } {
    const token = randomBytes(32).toString('hex');
    this.sessions.set(token, session);
    const { port } = this.server!.address() as AddressInfo;
    return {
      url: `http://127.0.0.1:${port}/mcp`,
      token,
      close: () => this.sessions.delete(token),
    };
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const reply = (status: number, body?: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const session = this.sessions.get(
      req.headers.authorization?.replace(/^Bearer /, '') ?? '',
    );
    if (!session) return reply(401, { error: 'unauthorized' });
    // No server-sent stream is offered.
    if (req.method !== 'POST') return reply(405);
    try {
      const message = JSON.parse(await readBody(req)) as Rpc;
      if (message.id === undefined) return reply(202);
      const answer = await this.answer(message, session);
      reply(200, { jsonrpc: '2.0', id: message.id, ...answer });
    } catch (error) {
      this.log.error('Tool request failed', error);
      reply(400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Bad request' },
      });
    }
  }

  private async answer({ method, params }: Rpc, session: Session) {
    switch (method) {
      case 'initialize':
        return {
          result: {
            protocolVersion:
              (params as { protocolVersion?: string } | undefined)
                ?.protocolVersion ?? PROTOCOL,
            capabilities: { tools: {} },
            serverInfo: { name: 'tool-seo', version: '1.0.0' },
          },
        };
      case 'ping':
        return { result: {} };
      case 'tools/list':
        return { result: { tools: await this.tools() } };
      case 'tools/call':
        return {
          result: await this.call(
            params as { name: string; arguments?: unknown },
            session,
          ),
        };
      default:
        return { error: { code: -32601, message: `Unknown method ${method}` } };
    }
  }

  private async tools() {
    const granted = await this.permissions.granted();
    return [
      ...OWN_TOOLS,
      ...ACTIONS.filter((a) => granted.has(a.id)).map((a) => ({
        name: a.id,
        description: `${a.title}. ${a.hint ?? ''}${RISK_NOTE[a.risk]}`.trim(),
        inputSchema: schemaOf(inputOf(a)),
        annotations: {
          title: a.title,
          readOnlyHint: a.risk === 'read',
          destructiveHint: a.risk === 'danger',
        },
      })),
    ];
  }

  private async call(
    { name, arguments: args }: { name: string; arguments?: unknown },
    session: Session,
  ): Promise<ToolResult> {
    if (name === 'permissions_list')
      return ok(JSON.stringify(await this.permissions.groups()));
    if (name === 'permissions_request')
      return this.requestPermissions(args, session);
    if (name === 'skill_read') return this.readSkill(args, session);

    const action = ACTIONS.find((a) => a.id === name);
    if (!action) return failed(`Không có chức năng ${name}`);
    // Read again at every call, so taking a permission back also stops a run already going.
    const granted = await this.permissions.granted();
    if (!granted.has(action.id)) {
      session.begin(action.title)({ ok: false, detail: 'Chưa được cấp quyền' });
      session.onAsk(askFor('permission', action));
      return failed(
        `Người dùng chưa cấp quyền "${action.title}". ${ASK_FOR_PERMISSION}`,
      );
    }
    let end: ReturnType<Session['begin']> | null = null;
    try {
      const request = this.runner.prepare(action, args);
      if (
        action.risk === 'danger' &&
        !this.confirmed(action, request, session)
      ) {
        const { id } = request.input;
        session.onAsk({
          ...askFor('confirm', action),
          ...(typeof id === 'number' ? { detail: `số ${id}` } : {}),
        });
        return ok(
          `CHƯA LÀM. "${action.title}" không hoàn tác được. Trả lời người dùng ngay bây giờ: nói rõ sẽ làm gì, với mục nào. Nút Đồng ý hiện sẵn dưới câu trả lời, đừng bảo họ gõ chữ. Khi họ đồng ý ở tin nhắn sau, gọi lại đúng chức năng này với đúng dữ liệu này.`,
        );
      }
      end = session.begin(action.title, subjectOf(request.input));
      const data = await this.runner.run(action, request, {
        user: session.user,
        signal: session.signal,
        granted,
      });
      end({ ok: true, ...outcomeOf(action.id, request.input, data) });
      return action.returnsImages
        ? { content: imageContent(data) }
        : ok(fitResult(data));
    } catch (error) {
      if (!(error instanceof ToolError)) this.log.error(name, error);
      const detail =
        error instanceof ToolError ? error.message : 'Lỗi trong tool';
      end ??= session.begin(action.title);
      end({ ok: false, detail: detail.slice(0, 300) });
      return failed(detail);
    }
  }

  private confirmed(
    action: Action,
    { path, body }: ReturnType<ToolRunner['prepare']>,
    session: Session,
  ): boolean {
    const key = JSON.stringify([session.threadId, action.id, path, body]);
    const askedIn = this.waiting.get(key);
    if (askedIn && askedIn !== session.questionId) {
      this.waiting.delete(key);
      return true;
    }
    this.waiting.set(key, session.questionId);
    return false;
  }

  private async requestPermissions(
    args: unknown,
    session: Session,
  ): Promise<ToolResult> {
    const wanted = PermissionRequest.safeParse(args);
    if (!wanted.success) return failed('Cần ids của các chức năng');
    const granted = await this.permissions.granted();
    const unknown = wanted.data.ids.filter(
      (id) => !ACTIONS.some((a) => a.id === id),
    );
    if (unknown.length > 0)
      return failed(`Không có chức năng ${unknown.join(', ')}`);
    const off = ACTIONS.filter(
      (a) => wanted.data.ids.includes(a.id) && !granted.has(a.id),
    );
    if (off.length === 0)
      return ok('Các chức năng này đã bật, dùng được ngay.');
    for (const action of off) session.onAsk(askFor('permission', action));
    return ok(ASK_FOR_PERMISSION);
  }

  private async readSkill(
    args: unknown,
    session: Session,
  ): Promise<ToolResult> {
    const wanted = SkillRead.safeParse(args);
    if (!wanted.success) return failed('Cần name của skill');
    const { name, file } = wanted.data;
    const skill = (await this.skills.list()).find(
      (s) => s.enabled && s.name === name,
    );
    const found = skill?.files.find((f) => f.path === file);
    if (!skill || !found)
      return failed(
        skill
          ? `Skill ${name} chỉ có: ${skill.files.map((f) => f.path).join(', ')}`
          : `Không có skill ${name} đang bật`,
      );
    session.begin(`Đọc skill ${name}`)({ ok: true, detail: file });
    return ok(found.content);
  }
}

const ASK_FOR_PERMISSION =
  'Nút bật quyền hiện sẵn dưới câu trả lời. Dừng ở đây, nói ngắn cần quyền nào và để làm gì; khi họ bật xong sẽ có tin nhắn làm tiếp.';

const askFor = (
  kind: ClaudeAsk['kind'],
  { id, title, risk }: Action,
): ClaudeAsk => ({ kind, id, title, risk });

const ok = (text: string): ToolResult => ({
  content: [{ type: 'text', text }],
});
const failed = (text: string): ToolResult => ({ ...ok(text), isError: true });

function schemaOf(schema: z.ZodType): unknown {
  const json = z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
    reused: 'inline',
  });
  delete json.$schema;
  return json;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_BODY) throw new Error('Request too large');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

/** One line of `claude -p --output-format stream-json`, reduced to what the plugin shows. */
export type CliEvent =
  | { type: 'delta'; text: string }
  | { type: 'activity'; label: string; clear: boolean }
  /** The built-in web tools; the functions of the tool report themselves. */
  | { type: 'step'; id: string; title: string; detail: string }
  | { type: 'step_end'; id: string; ok: boolean }
  | { type: 'result'; text: string; usage?: CliUsage }
  | { type: 'error'; message: string; code: CliErrorCode };

/** Tokens of one answer; `cached` ones were read again and cost a small part of the price. */
export type CliUsage = {
  input: number;
  cached: number;
  stored: number;
  output: number;
};

export type CliErrorCode = 'auth' | 'limit' | 'session_missing' | 'other';

type Json = Record<string, unknown>;
const obj = (value: unknown): Json =>
  value !== null && typeof value === 'object' ? (value as Json) : {};
const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';

const TOOL_LABELS: Record<string, string> = {
  WebSearch: 'Đang tìm trên web',
  WebFetch: 'Đang đọc trang web',
};

const WEB_STEPS: Record<string, string> = {
  WebSearch: 'Tìm trên web',
  WebFetch: 'Đọc trang web',
};

/** A message holds one block: the program prints each block of an answer on its own line. */
function readWebStep(data: Json): CliEvent | null {
  const { content } = obj(data.message);
  for (const block of Array.isArray(content) ? content.map(obj) : []) {
    const title = WEB_STEPS[str(block.name)];
    if (block.type === 'tool_use' && title) {
      const input = obj(block.input);
      const detail = (str(input.query) || str(input.url)).slice(0, 200);
      return { type: 'step', id: str(block.id), title, detail };
    }
    if (block.type === 'tool_result')
      return {
        type: 'step_end',
        id: str(block.tool_use_id),
        ok: block.is_error !== true,
      };
  }
  return null;
}

export function readCliLine(line: string): CliEvent | null {
  let data: Json;
  try {
    data = obj(JSON.parse(line));
  } catch {
    return null;
  }
  // Only the main conversation is shown.
  if (data.parent_tool_use_id) return null;

  if (data.type === 'stream_event') {
    const event = obj(data.event);
    if (event.type === 'content_block_start') {
      const block = obj(event.content_block);
      if (block.type === 'tool_use' || block.type === 'server_tool_use')
        return {
          type: 'activity',
          label: TOOL_LABELS[str(block.name)] ?? 'Đang làm việc trong tool',
          clear: true,
        };
      if (block.type === 'thinking')
        return { type: 'activity', label: 'Đang suy nghĩ', clear: false };
    }
    if (event.type === 'content_block_delta') {
      const delta = obj(event.delta);
      if (delta.type === 'text_delta' && str(delta.text))
        return { type: 'delta', text: str(delta.text) };
    }
    return null;
  }
  if (data.type === 'system' && data.subtype === 'api_retry')
    return {
      type: 'activity',
      label: 'Claude đang bận, chờ thử lại',
      clear: false,
    };
  if (data.type === 'assistant' || data.type === 'user')
    return readWebStep(data);
  if (data.type !== 'result') return null;

  const text = str(data.result);
  if (data.is_error !== true && data.subtype === 'success')
    return { type: 'result', text, usage: readUsage(data.usage) };

  const errors = Array.isArray(data.errors) ? data.errors.map(str) : [];
  return errorEvent(
    text || errors.filter(Boolean).join('; '),
    data.startup_failure_reason === 'resume_target_not_found',
  );
}

function readUsage(raw: unknown): CliUsage | undefined {
  const usage = obj(raw);
  const count = (key: string) => Number(usage[key]) || 0;
  if (typeof usage.output_tokens !== 'number') return undefined;
  return {
    input: count('input_tokens'),
    cached: count('cache_read_input_tokens'),
    stored: count('cache_creation_input_tokens'),
    output: usage.output_tokens,
  };
}

/** "resets 7pm (UTC)" as the reader's own clock: the machine runs on UTC, the readers live in Vietnam. */
function resetInVietnam(raw: string): string {
  const found = /resets\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*\(UTC\)/i.exec(
    raw,
  );
  if (!found) return '';
  const utc = (Number(found[1]) % 12) + (/pm/i.test(found[3]) ? 12 : 0);
  const hour = String((utc + 7) % 24).padStart(2, '0');
  return `, dùng lại được từ ${hour}:${found[2] ?? '00'} giờ Việt Nam`;
}

/** Turns the CLI's own message into one the page can show. */
export function errorEvent(
  raw: string,
  sessionMissing = /no conversation found/i.test(raw),
): Extract<CliEvent, { type: 'error' }> {
  if (sessionMissing)
    return { type: 'error', code: 'session_missing', message: raw };
  if (
    /not logged in|\/login|login expired|login reached|authentication|oauth|\b401\b/i.test(
      raw,
    )
  )
    return {
      type: 'error',
      code: 'auth',
      message:
        'Claude Code chưa đăng nhập hoặc phiên đã hết hạn. Đăng nhập lại trên máy chạy API rồi thử lại, xem hướng dẫn ở phần cài đặt của trang này.',
    };
  if (/limit|\b429\b/i.test(raw))
    return {
      type: 'error',
      code: 'limit',
      message: `Gói Claude đã chạm giới hạn sử dụng${resetInVietnam(raw)}. Claude báo: ${raw.slice(0, 200)}`,
    };
  return {
    type: 'error',
    code: 'other',
    message: raw
      ? `Claude Code báo lỗi: ${raw.slice(0, 300)}`
      : 'Claude Code dừng giữa chừng mà không báo lý do.',
  };
}

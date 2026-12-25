#!/usr/bin/env node
// Stands in for Claude Code in tests: same arguments and same output lines as version 2.1.357, no network.
// Words in the prompt pick the behaviour. FAKE state (sessions, sign-in) lives in $CLAUDE_CONFIG_DIR.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const args = process.argv.slice(2);
const home = process.env.CLAUDE_CONFIG_DIR ?? '/tmp/fake-claude';
mkdirSync(home, { recursive: true });
const flag = (name) => args[args.indexOf(name) + 1];
const has = (name) => args.includes(name);
const say = (line) => process.stdout.write(`${JSON.stringify(line)}\n`);

if (has('--version')) {
  console.log('2.1.357 (Claude Code)');
  process.exit(0);
}
const token = process.env.CLAUDE_CODE_OAUTH_TOKEN;
if (args[0] === 'auth' && token) {
  // Like the real program: any token counts as signed in here, and no account is named.
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'oauth_token' }));
  process.exit(0);
}
if (args[0] === 'auth') {
  const method = existsSync(join(home, 'method'))
    ? readFileSync(join(home, 'method'), 'utf8')
    : 'none';
  console.log(
    JSON.stringify({
      loggedIn: method !== 'none',
      authMethod: method,
      email: 'chu@example.com',
      subscriptionType: 'max',
    }),
  );
  process.exit(method === 'none' ? 1 : 0);
}

let prompt = '';
for await (const part of process.stdin) prompt += part;
// Pictures arrive as one JSON message instead of plain text.
let images = [];
if (has('--input-format')) {
  const { content } = JSON.parse(prompt).message;
  images = content.filter((c) => c.type === 'image').map((c) => c.source);
  prompt = content.find((c) => c.type === 'text').text;
}
const session = has('--resume') ? flag('--resume') : flag('--session-id');
const file = join(home, `session-${session}`);
if (has('--resume') && !existsSync(file)) {
  const message = `No conversation found with session ID: ${session}`;
  console.error(message);
  say({
    type: 'result',
    subtype: 'error_during_execution',
    is_error: true,
    errors: [message],
    startup_failure_reason: 'resume_target_not_found',
  });
  process.exit(1);
}
writeFileSync(file, prompt);
const system = readFileSync(flag('--system-prompt-file'), 'utf8');
const factCheck = prompt.includes('<doi_chieu>');
const revising = prompt.includes('<diem_can_sua>');
writeFileSync(
  join(
    home,
    factCheck
      ? 'last-factcheck.json'
      : revising
        ? 'last-revise.json'
        : 'last-run.json',
  ),
  JSON.stringify({ args, prompt, system, images, env: Object.keys(process.env) }),
);

const stream = (event) =>
  say({
    type: 'stream_event',
    event,
    parent_tool_use_id: null,
    session_id: session,
  });
const text = async (value, pause) => {
  stream({
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'text', text: '' },
  });
  for (const piece of value.match(/[\s\S]{1,24}/g) ?? []) {
    stream({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: piece },
    });
    await sleep(pause);
  }
  stream({ type: 'content_block_stop', index: 0 });
};
const pause = Number(readable('pause') ?? 1);
function readable(name) {
  return existsSync(join(home, name))
    ? readFileSync(join(home, name), 'utf8')
    : undefined;
}

say({
  type: 'system',
  subtype: 'init',
  session_id: session,
  tools: flag('--tools').split(',').filter(Boolean),
  apiKeySource: 'none',
});
if (token?.includes('expired')) {
  say({
    type: 'result',
    subtype: 'success',
    is_error: true,
    result: 'Not logged in · Please run /login',
  });
  process.exit(1);
}
if (prompt.includes('HẾT HẠN MỨC')) {
  const message = "You've hit your session limit · resets 3pm";
  say({ type: 'result', subtype: 'success', is_error: true, result: message });
  process.exit(0);
}
if (prompt.includes('CHẾT ĐỘT NGỘT')) {
  await text('Đang viết dở', pause);
  process.exit(9);
}
stream({
  type: 'content_block_start',
  index: 0,
  content_block: { type: 'thinking', thinking: '' },
});
await sleep(pause * 20);
if (flag('--tools').includes('WebSearch')) {
  await text('Để tôi tra thử.', pause);
  stream({
    type: 'content_block_start',
    index: 1,
    content_block: { type: 'tool_use', name: 'WebSearch', input: {} },
  });
  const id = 'toolu_web';
  const input = { query: 'giá màng PE' };
  say({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id, name: 'WebSearch', input }] },
  });
  await sleep(pause * 40);
  say({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id }] },
  });
}
/** "GỌI name {json}" in the question uses the functions of the tool, the way the real program does. */
async function callTool([, name, input]) {
  const { seo } = JSON.parse(flag('--mcp-config')).mcpServers;
  const key = seo.headers.Authorization.replace(
    /\$\{(\w+)\}/,
    (_, variable) => process.env[variable],
  );
  let id = 0;
  const rpc = async (method, params) => {
    const response = await fetch(seo.url, {
      method: 'POST',
      headers: { authorization: key, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: (id += 1), method, params }),
    });
    return (await response.json()).result;
  };
  await rpc('initialize', { protocolVersion: '2025-06-18' });
  const { tools } = await rpc('tools/list');
  writeFileSync(join(home, 'tools.json'), JSON.stringify(tools));
  const result = await rpc('tools/call', {
    name,
    arguments: JSON.parse(input),
  });
  return result.content[0].text;
}
const wanted = /GỌI (\w+) (\{.*\})/.exec(prompt);
const answer = wanted
  ? await callTool(wanted)
  : factCheck
    ? (readable('fixes.json') ?? '[]')
    : prompt.includes('Viết một bài SEO') || revising
      ? ((revising && existsSync(join(home, 'revised.md'))
          ? readFileSync(join(home, 'revised.md'), 'utf8')
          : null) ??
        readFileSync(new URL('./article.md', import.meta.url), 'utf8'))
      : prompt.includes('CHẠY LÂU')
        ? 'Một câu trả lời rất dài. '.repeat(2000)
        : 'Có, **màng PE 17 micron** hợp để quấn tay.\n\n| Loại | Độ dày | Dùng khi |\n|---|---|---|\n| Quấn tay | 17 micron | Kiện nhỏ, quấn thủ công |\n| Quấn máy | 23 micron | Kiện nặng, quấn hàng loạt |\n\n### Cách chọn\n\n- Kiện dưới 500 kg: quấn tay 3 vòng.\n- Kiện nặng hơn: quấn máy.\n\nXem thêm [màng PE quấn pallet](https://hupuna.com/mang-pe).';
await text(answer, pause);
say({
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: answer,
  usage: {
    input_tokens: 11,
    cache_read_input_tokens: 22,
    cache_creation_input_tokens: 33,
    output_tokens: 44,
  },
  session_id: session,
});

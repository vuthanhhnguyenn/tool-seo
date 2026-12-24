import { errorEvent, readCliLine } from './cli-output';

const line = (value: unknown) => readCliLine(JSON.stringify(value));
const event = (value: unknown, extra = {}) =>
  line({
    type: 'stream_event',
    event: value,
    parent_tool_use_id: null,
    ...extra,
  });

describe('readCliLine', () => {
  it('reads text, thinking and tools', () => {
    const delta = {
      type: 'content_block_delta',
      delta: { type: 'text_delta', text: 'Chào' },
    };
    expect(event(delta)).toEqual({ type: 'delta', text: 'Chào' });
    expect(event(delta, { parent_tool_use_id: 'toolu_1' })).toBeNull();
    expect(
      event({
        type: 'content_block_start',
        content_block: { type: 'thinking' },
      }),
    ).toMatchObject({ type: 'activity', clear: false });
    expect(
      event({
        type: 'content_block_start',
        content_block: { type: 'tool_use', name: 'WebFetch' },
      }),
    ).toEqual({ type: 'activity', label: 'Đang đọc trang web', clear: true });
  });

  it('ignores noise', () => {
    for (const raw of ['', 'not json', 'null', '[]', '{"type":"system"}'])
      expect(readCliLine(raw)).toBeNull();
  });

  it('never takes an error for an answer, although its subtype is success', () => {
    // Recorded from Claude Code 2.1.357 without a login.
    expect(
      line({
        type: 'result',
        subtype: 'success',
        is_error: true,
        api_error: 'no_credential',
        result: 'Not logged in · Please run /login',
      }),
    ).toMatchObject({ type: 'error', code: 'auth' });
    expect(
      line({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'Xong',
      }),
    ).toEqual({ type: 'result', text: 'Xong' });
  });

  it('recognises a lost session and a usage limit', () => {
    expect(
      line({
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        errors: ['No conversation found with session ID: x'],
        startup_failure_reason: 'resume_target_not_found',
      }),
    ).toMatchObject({ code: 'session_missing' });
    expect(
      errorEvent("You've hit your session limit · resets 3pm"),
    ).toMatchObject({ code: 'limit' });
    expect(
      errorEvent("You've hit your 5-hour limit · resets 7pm (UTC)").message,
    ).toContain('dùng lại được từ 02:00 giờ Việt Nam');
    expect(
      errorEvent("You've hit your 5-hour limit · resets 12:30am (UTC)").message,
    ).toContain('từ 07:30 giờ');
    expect(errorEvent('')).toMatchObject({ code: 'other' });
  });
});

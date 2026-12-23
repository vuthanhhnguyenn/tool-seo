/** Claude Code moves a longer tool result to a file, which Claude cannot open here. */
const MAX_CHARS = 45_000;
const STEPS = [
  { text: 4_000, items: 200 },
  { text: 1_000, items: 100 },
  { text: 400, items: 60 },
  { text: 200, items: 30 },
  { text: 100, items: 15 },
];

/** JSON of a result, shortened only as much as needed and always saying so. */
export function fitResult(value: unknown): string {
  const full = JSON.stringify(value) ?? 'null';
  if (full.length <= MAX_CHARS) return full;
  let short = '';
  for (const limit of STEPS) {
    short = JSON.stringify(shorten(value, limit));
    if (short.length <= MAX_CHARS) break;
  }
  return `Dữ liệu quá dài nên đã rút gọn; chỗ bị cắt có ghi "đã cắt". Lọc hẹp hơn hoặc đọc từng phần nếu cần đủ.\n${short.slice(0, MAX_CHARS)}`;
}

function shorten(
  value: unknown,
  limit: { text: number; items: number },
): unknown {
  if (typeof value === 'string')
    return value.length > limit.text
      ? `${value.slice(0, limit.text)}… (đã cắt ${value.length - limit.text} ký tự)`
      : value;
  if (Array.isArray(value)) {
    const items = value.slice(0, limit.items).map((v) => shorten(v, limit));
    return value.length > limit.items
      ? [...items, `(đã cắt ${value.length - limit.items} mục)`]
      : items;
  }
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key, shorten(v, limit)]),
    );
  return value;
}

// Google Keyword Planner export: optional source of search volume.

const SUFFIX: Record<string, number> = { k: 1000, m: 1_000_000 };

function toNumber(s: string): number | null {
  const m = /^([\d.,]+)\s*([km])?$/i.exec(s.trim());
  if (!m) return null;
  const suffix = SUFFIX[m[2]?.toLowerCase() ?? ''];
  // With K or M a separator is a decimal point, without it a thousands mark.
  const digits = suffix ? m[1].replace(',', '.') : m[1].replace(/[.,]/g, '');
  const n = Number(digits) * (suffix ?? 1);
  return Number.isFinite(n) ? n : null;
}

/** "1K – 10K" gives the midpoint. */
function volumeOf(cell: string): number | null {
  const parts = cell.split(/\s*[–—-]\s*/).map(toNumber);
  if (parts.some((p) => p === null)) return null;
  return Math.round(
    (parts as number[]).reduce((a, b) => a + b, 0) / parts.length,
  );
}

function cells(line: string, sep: string): string[] {
  const out = [''];
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' && quoted && line[i + 1] === '"')
      out[out.length - 1] += line[++i];
    else if (c === '"') quoted = !quoted;
    else if (c === sep && !quoted) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((x) => x.trim());
}

export function parsePlannerCsv(
  buf: Buffer,
): { keyword: string; volume: number | null }[] {
  const utf16 = buf[0] === 0xff && buf[1] === 0xfe;
  const text = buf
    .toString(utf16 ? 'utf16le' : 'utf8')
    .replace(/^\uFEFF/, '')
    .normalize('NFC');
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const sep = lines[i].includes('\t') ? '\t' : ',';
    const head = cells(lines[i], sep).map((c) => c.toLowerCase());
    const k = head.indexOf('keyword');
    if (k < 0) continue;
    const v = head.findIndex((c) => c.startsWith('avg. monthly searches'));
    return lines
      .slice(i + 1)
      .map((line) => cells(line, sep))
      .filter((row) => row[k])
      .map((row) => ({ keyword: row[k], volume: volumeOf(row[v] ?? '') }));
  }
  throw new Error('File không có cột "Keyword" của Keyword Planner');
}

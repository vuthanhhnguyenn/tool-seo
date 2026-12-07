// The run as a spreadsheet: one row per keyword, the user's edits applied.
import { effective, type KeywordDto, type RunDetailDto } from "@seo/shared";
import { DROP, INTENT, KEYWORD_STATUS, SOURCE } from "../../_components/labels";

const HEADER = ["Cụm", "Từ khóa", "Vai trò", "Ý định tìm kiếm", "Trạng thái", "Lượt tìm", "Vị trí hupuna.com (cụm)", "Nguồn", "Lý do loại"];

/** Keywords and Google titles are outside text: never let a spreadsheet run them as formulas. */
function cell(value: string | number | null): string {
  let text = value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv({ keywords, clusters }: RunDetailDto): string {
  const row = (k: KeywordDto) => {
    const c = clusters.find((x) => x.id === effective(k.clusterId));
    const intent = c ? effective(c.intent) : null;
    return [
      c ? effective(c.name) : "",
      k.text,
      c ? (effective(c.headKeywordId) === k.id ? "Chính" : "Phụ") : "",
      intent ? INTENT[intent] : "",
      KEYWORD_STATUS[effective(k.status)],
      k.volume,
      c?.ownPosition ?? null,
      SOURCE[k.source],
      effective(k.status) === "drop" && k.dropReason ? (DROP[k.dropReason as keyof typeof DROP] ?? k.dropReason) : "",
    ];
  };
  const grouped = clusters.flatMap((c) =>
    keywords
      .filter((k) => effective(k.clusterId) === c.id)
      .sort((a, b) => Number(b.id === effective(c.headKeywordId)) - Number(a.id === effective(c.headKeywordId))),
  );
  const rest = keywords.filter((k) => !grouped.includes(k));
  const table = [HEADER, ...[...grouped, ...rest].map(row)];
  return "﻿" + table.map((r) => r.map(cell).join(",")).join("\r\n");
}

export function downloadCsv(detail: RunDetailDto) {
  const url = URL.createObjectURL(new Blob([toCsv(detail)], { type: "text/csv;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: `tu-khoa-luot-${detail.run.id}.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

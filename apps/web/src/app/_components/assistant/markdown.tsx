import type { ReactNode } from "react";

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    index % 2 ? <strong key={index}>{part.slice(2, -2)}</strong> : part,
  );
}

export function AssistantMarkdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.split(/\r?\n/);
  const bullet = /^\s*[-*]\s+(.+)$/;
  for (let i = 0; i < lines.length;) {
    const start = i;
    let match = bullet.exec(lines[i]);
    if (!match) {
      if (lines[i].trim()) blocks.push(<p key={i}>{inline(lines[i])}</p>);
      i++;
      continue;
    }
    const items: ReactNode[] = [];
    while (match) {
      items.push(<li key={i}>{inline(match[1])}</li>);
      i++;
      match = bullet.exec(lines[i] ?? "");
    }
    blocks.push(<ul key={start} className="list-disc pl-5">{items}</ul>);
  }
  return <div className="grid gap-1">{blocks}</div>;
}

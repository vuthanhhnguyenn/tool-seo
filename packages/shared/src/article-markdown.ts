import type { DraftLink } from "./rules.schema";

/** The Markdown subset an SEO article uses, parsed once for the preview, the HTML export and the rule check. */
export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "link"; href: string; children: Inline[] };

export type Block =
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "quote"; children: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "table"; head: Inline[][]; rows: Inline[][][] }
  | { type: "code"; text: string }
  | { type: "rule" };

const INLINE =
  /`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)|\*\*(?=\S)(.+?)(?<=\S)\*\*|\*(?=[^\s*])([^*\n]+?)(?<=\S)\*/;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let rest = text;
  while (rest) {
    const match = INLINE.exec(rest);
    if (!match) {
      out.push({ type: "text", text: rest });
      break;
    }
    if (match.index > 0) out.push({ type: "text", text: rest.slice(0, match.index) });
    const [whole, code, label, href, strong, em] = match;
    if (code !== undefined) out.push({ type: "code", text: code });
    else if (label !== undefined) out.push({ type: "link", href, children: parseInline(label) });
    else if (strong !== undefined) out.push({ type: "strong", children: parseInline(strong) });
    else out.push({ type: "em", children: parseInline(em) });
    rest = rest.slice(match.index + whole.length);
  }
  return out;
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/;
const BULLET = /^\s*[-*+]\s+(.+)$/;
const NUMBER = /^\s*\d+[.)]\s+(.+)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const FENCE = /^\s*```/;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => parseInline(cell.trim()));

export function parseMarkdown(markdown: string): Block[] {
  const lines = markdown.split(/\r?\n/);
  const blocks: Block[] = [];
  const tableAt = (i: number) =>
    lines[i].includes("|") && i + 1 < lines.length && lines[i + 1].includes("|") && DIVIDER.test(lines[i + 1]);
  const special = (i: number) =>
    HEADING.test(lines[i]) || BULLET.test(lines[i]) || NUMBER.test(lines[i]) || RULE.test(lines[i]) ||
    FENCE.test(lines[i]) || lines[i].startsWith(">") || tableAt(i);

  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (FENCE.test(line)) {
      const body: string[] = [];
      for (i++; i < lines.length && !FENCE.test(lines[i]); i++) body.push(lines[i]);
      i++;
      blocks.push({ type: "code", text: body.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, children: parseInline(heading[2]) });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ type: "rule" });
      i++;
      continue;
    }
    if (tableAt(i)) {
      const head = cells(line);
      const rows: Inline[][][] = [];
      for (i += 2; i < lines.length && lines[i].includes("|"); i++) rows.push(cells(lines[i]));
      blocks.push({ type: "table", head, rows });
      continue;
    }
    if (BULLET.test(line) || NUMBER.test(line)) {
      const ordered = !BULLET.test(line);
      const pattern = ordered ? NUMBER : BULLET;
      const items: Inline[][] = [];
      while (i < lines.length) {
        const item = pattern.exec(lines[i]);
        if (item) {
          items.push(parseInline(item[1]));
          i++;
        } else if (!lines[i].trim() && pattern.test(lines[i + 1] ?? "")) i++;
        else break;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }
    const quote = line.startsWith(">");
    const body = [line.replace(/^>\s?/, "").trim()];
    for (i++; i < lines.length && lines[i].trim() && (quote ? lines[i].startsWith(">") : !special(i)); i++)
      body.push(lines[i].replace(/^>\s?/, "").trim());
    blocks.push({ type: quote ? "quote" : "paragraph", children: parseInline(body.join(" ")) });
  }
  return blocks;
}

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const inlineHtml = (nodes: Inline[]): string =>
  nodes
    .map((node) => {
      if (node.type === "text") return escape(node.text);
      if (node.type === "code") return `<code>${escape(node.text)}</code>`;
      if (node.type === "link") return `<a href="${escape(node.href)}">${inlineHtml(node.children)}</a>`;
      return `<${node.type}>${inlineHtml(node.children)}</${node.type}>`;
    })
    .join("");

/** HTML to paste into WordPress; everything from the text is escaped. */
export function markdownToHtml(markdown: string): string {
  return parseMarkdown(markdown)
    .map((block) => {
      switch (block.type) {
        case "heading":
          return `<h${block.level}>${inlineHtml(block.children)}</h${block.level}>`;
        case "paragraph":
          return `<p>${inlineHtml(block.children)}</p>`;
        case "quote":
          return `<blockquote><p>${inlineHtml(block.children)}</p></blockquote>`;
        case "list": {
          const tag = block.ordered ? "ol" : "ul";
          return `<${tag}>${block.items.map((item) => `<li>${inlineHtml(item)}</li>`).join("")}</${tag}>`;
        }
        case "table": {
          const row = (tag: string, line: Inline[][]) =>
            `<tr>${line.map((cell) => `<${tag}>${inlineHtml(cell)}</${tag}>`).join("")}</tr>`;
          return `<table><thead>${row("th", block.head)}</thead><tbody>${block.rows.map((line) => row("td", line)).join("")}</tbody></table>`;
        }
        case "code":
          return `<pre><code>${escape(block.text)}</code></pre>`;
        case "rule":
          return "<hr>";
      }
    })
    .join("\n");
}

export type WrittenArticle = {
  title: string;
  /** Three SEO title options; falls back to [title, title, title] if title2/title3 are absent. */
  titles: [string, string, string];
  meta: string;
  slug: string;
  h1: string;
  /** Markdown after the front matter and without the H1: WordPress prints the H1 itself. */
  body: string;
  intro: string;
  sections: { heading: string; level: 2 | 3; text: string; sourceIds: string[] }[];
  faq: { question: string; answer: string }[];
  links: DraftLink[];
  /** Pictures the article asks for; section -1 is the one under the opening. */
  images: { sectionIndex: number; alt: string; shot: string }[];
};

const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)/g;
/** `![alt](anh: what the picture shows)` on a line of its own. */
const IMAGE = /^\s*!\[([^\]\n]*)\]\(\s*(?:ảnh|anh)\s*:\s*(.+?)\s*\)\s*$/i;
const FAQ = /câu hỏi thường gặp|hỏi đáp|\bfaq\b/i;

/**
 * Reads the article format asked for in prompts/claude-cli/write.md: front matter, one H1, intro, H2/H3 sections.
 * Null when the text is not an article (a refusal, a question back, or cut off before the first section).
 */
export function parseWrittenArticle(markdown: string, siteHost = "hupuna.com"): WrittenArticle | null {
  const start = markdown.search(/^---\s*$/m);
  const front = start === -1 ? null : /^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/.exec(markdown.slice(start));
  if (!front) return null;
  const field = (name: string) =>
    (new RegExp(`^${name}:[ \\t]*(.*)$`, "im").exec(front[1])?.[1] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2");
  const lines = markdown.slice(start + front[0].length).trim().split(/\r?\n/);

  let h1 = "";
  const body: string[] = [];
  type Part = { heading: string; level: 0 | 2 | 3; lines: string[]; images: { alt: string; shot: string }[] };
  const parts: Part[] = [{ heading: "", level: 0, lines: [], images: [] }];
  for (const line of lines) {
    const image = IMAGE.exec(line.normalize("NFC"));
    if (image) {
      parts[parts.length - 1].images.push({ alt: image[1].trim(), shot: image[2] });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading && heading[1].length === 1 && !h1) {
      h1 = heading[2];
      continue;
    }
    body.push(line);
    if (heading && (heading[1].length === 2 || heading[1].length === 3))
      parts.push({ heading: heading[2], level: heading[1].length as 2 | 3, lines: [], images: [] });
    else parts[parts.length - 1].lines.push(line);
  }

  const faq: WrittenArticle["faq"] = [];
  const sections: WrittenArticle["sections"] = [];
  const links: DraftLink[] = [];
  const images: WrittenArticle["images"] = [];
  let intro = "";
  let inFaq = false;
  for (const part of parts) {
    if (part.level === 2) inFaq = FAQ.test(part.heading);
    const raw = part.lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    const text = raw.replace(LINK, "$1");
    if (inFaq) {
      if (part.level === 3) faq.push({ question: part.heading, answer: text });
      continue;
    }
    const sectionIndex = part.level === 0 ? -1 : sections.length;
    for (const image of part.images) images.push({ sectionIndex, ...image });
    for (const [, anchor, url] of raw.matchAll(LINK)) {
      const host = URL.canParse(url) ? new URL(url).hostname : "";
      const internal = host === siteHost || host.endsWith(`.${siteHost}`);
      links.push({ sectionIndex, anchor, url, kind: internal ? "internal" : "external" });
    }
    if (part.level === 0) intro = text;
    else sections.push({ heading: part.heading, level: part.level, text, sourceIds: [] });
  }
  if (sections.length === 0) return null;
  const title = field("title");
  const title2 = field("title2") || title;
  const title3 = field("title3") || title;
  return { title, titles: [title, title2, title3], meta: field("meta"), slug: field("slug"), h1, body: body.join("\n").replace(/\n{3,}/g, "\n\n").trim(), intro, sections, faq, links, images };
}

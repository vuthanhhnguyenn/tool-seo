import { Fragment, memo, useMemo, type ReactNode } from "react";
import { parseMarkdown, type Block, type Inline } from "@seo/shared";
import { splitLinks } from "../_utils/split-links";

const LINK = {
  target: "_blank",
  rel: "noreferrer",
  className: "text-accent underline decoration-accent/30 underline-offset-[3px] hover:decoration-accent",
};

const linkify = (text: string): ReactNode =>
  splitLinks(text).map((part, i) => (part.href ? <a key={i} href={part.href} {...LINK}>{part.text}</a> : part.text));

/** A link inside a link is not valid, so the words of a link are shown as they are. */
function inline(nodes: Inline[], links = true): ReactNode {
  const linked = (text: string) => (links ? linkify(text) : text);
  return nodes.map((node, i) => {
    switch (node.type) {
      case "text":
        return <Fragment key={i}>{linked(node.text)}</Fragment>;
      case "code":
        return <code key={i} className="rounded bg-raised px-1.5 py-0.5 text-[0.9em]">{linked(node.text)}</code>;
      case "strong":
        return <strong key={i} className="font-semibold">{inline(node.children, links)}</strong>;
      case "em":
        return <em key={i}>{inline(node.children, links)}</em>;
      case "link":
        return (
          <a key={i} href={node.href} {...LINK}>
            {inline(node.children, false)}
          </a>
        );
    }
  });
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "heading": {
      // The page already has its own h1.
      const Tag = `h${Math.min(block.level + 1, 6)}` as "h2";
      const size = block.level <= 1 ? "text-2xl" : block.level === 2 ? "text-xl pt-4" : "text-[17px] pt-2";
      return <Tag className={`${size} font-semibold leading-snug text-balance first:pt-0`}>{inline(block.children)}</Tag>;
    }
    case "paragraph":
      return <p>{inline(block.children)}</p>;
    case "quote":
      return <blockquote className="border-l-2 border-line pl-4 text-muted">{inline(block.children)}</blockquote>;
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag className={`${block.ordered ? "list-decimal" : "list-disc"} flex flex-col gap-1.5 pl-6 marker:text-muted`}>
          {block.items.map((item, i) => <li key={i}>{inline(item)}</li>)}
        </Tag>
      );
    }
    case "table":
      return (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full border-collapse text-left text-[15px]">
            <thead className="bg-raised">
              <tr>{block.head.map((cell, i) => <th key={i} className="px-3.5 py-2.5 align-bottom">{inline(cell)}</th>)}</tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i} className="border-t border-line">
                  {row.map((cell, j) => <td key={j} className="min-w-28 px-3.5 py-2.5 align-top">{inline(cell)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "code":
      return <pre className="overflow-x-auto rounded-xl bg-raised p-4 text-sm"><code>{linkify(block.text)}</code></pre>;
    case "rule":
      return <hr className="border-line" />;
  }
}

export const MarkdownView = memo(function MarkdownView({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className="markdown flex min-w-0 flex-col gap-3.5 text-[16px] leading-[1.7] [overflow-wrap:anywhere]">
      {blocks.map((block, i) => <BlockView key={i} block={block} />)}
    </div>
  );
});

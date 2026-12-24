export type TextPart = { text: string; href?: string };

// A full address, or the path of a page of this tool written on its own.
const ADDRESS = /https?:\/\/[^\s<>"'`[\]]+|(?<![^\s("'])\/(?:seo|pipeline|research|competitors|writing|my-assistant|data|images|ai-settings|rules)(?![\w-])[^\s<>"'`[\]]*/g;
/** Belongs to the sentence, not to the address. */
const TAIL = /[.,;:!?)…*]+$/;

/** Finds addresses typed as plain words, so they can be opened too. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  for (const match of text.matchAll(ADDRESS)) {
    let href = match[0].replace(TAIL, "");
    if (href.includes("(") && match[0][href.length] === ")") href += ")";
    if (match.index > at) parts.push({ text: text.slice(at, match.index) });
    parts.push({ text: href, href });
    at = match.index + href.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

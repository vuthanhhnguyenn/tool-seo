import type { ExportPackage } from "@seo/shared";
import { occurrences, tokens } from "./seo-check";

/** What Rank Math will find in the copied article: links by kind, and pictures that really have a file. */
export function packContents(pack: Pick<ExportPackage, "html" | "images" | "focusKeyword">) {
  // The export opens outside pages in a new tab; a photo credit is nofollow and does not count.
  const links = [...pack.html.matchAll(/<a\s[^>]*>/g)].map(([tag]) => tag).filter((tag) => !tag.includes("nofollow"));
  const external = links.filter((tag) => tag.includes('target="_blank"')).length;
  const pictures = pack.images.filter((i) => i.selected !== false && !i.pending && (i.generatedImageId || i.referenceUrl || i.publishedUrl));
  const focus = tokens(pack.focusKeyword);
  return {
    internal: links.length - external,
    external,
    images: pictures.length,
    focusAlt: focus.length > 0 && pictures.some((i) => occurrences(tokens(i.alt), focus) > 0),
  };
}

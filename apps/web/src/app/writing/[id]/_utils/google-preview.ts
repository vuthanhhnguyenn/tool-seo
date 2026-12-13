// What a Google result for the article will roughly look like: title, address and description, cut where Google cuts.
const TITLE_MAX = 60;
const META_MAX = 160;

/** Cuts by characters, not UTF-16 units, so a Vietnamese letter with marks counts once. */
function cut(text: string, max: number): string {
  const chars = Array.from(text.trim());
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("")}…`;
}

export function googlePreview({ title, meta, slug, host }: { title: string; meta: string; slug: string; host: string }) {
  return { title: cut(title, TITLE_MAX), url: slug.trim() ? `${host} › ${slug.trim()}` : host, meta: cut(meta, META_MAX) };
}

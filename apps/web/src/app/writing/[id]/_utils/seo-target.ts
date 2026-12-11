// Where in the article an onpage check looks, so a click on the check can scroll there.
import { INTRO } from "./draft-stream";
import type { NavId } from "../_components/section-nav";

const HEAD = new Set(["title-length", "title-start", "h1-keyword", "meta-length", "meta-keyword", "one-h1"]);

export function seoItemTarget(id: string, sections: number): NavId | null {
  if (HEAD.has(id)) return "head";
  if (id === "intro-keyword") return INTRO;
  if (id === "end-keyword") return sections > 0 ? sections - 1 : null;
  if (id === "heading-order") return sections > 0 ? 0 : null;
  return null;
}

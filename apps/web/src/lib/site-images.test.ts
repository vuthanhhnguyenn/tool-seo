import { afterEach, expect, it, vi } from "vitest";
import { syncSiteImages } from "./site-images";

afterEach(() => vi.unstubAllGlobals());

const media = (page: string) => [{ source_url: `https://hupuna.com/${page}.jpg`, alt_text: "", title: { rendered: `Hop-tra_${page}` } }];
type Saved = { last: boolean; startedAt: string; images: { url: string; label: string }[] };

function website(broken?: string) {
  const saved: Saved[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: URL | string, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith("https://hupuna.com/")) {
      saved.push(JSON.parse(String(init?.body)) as Saved);
      return Response.json({ siteUrl: "https://hupuna.com", count: 5, syncedAt: "2026-12-25T00:00:00.000Z" });
    }
    const page = new URL(url).searchParams.get("page")!;
    return page === broken ? new Response("", { status: 403 }) : Response.json(media(page), { headers: { "x-wp-totalpages": "5" } });
  }));
  return saved;
}

it("reads every page and marks only the last save as complete", async () => {
  const saved = website();
  const seen: number[] = [];
  await syncSiteImages("https://hupuna.com", (percent) => seen.push(percent));
  expect(saved.at(-1)?.last).toBe(true);
  expect(saved.flatMap((s) => s.images)).toHaveLength(5);
  expect(saved[0].images[0]).toEqual({ url: "https://hupuna.com/1.jpg", label: "Hop tra 1" });
  expect(seen.at(-1)).toBe(100);
});

it("never completes a reading with a page missing, so kept pictures stay", async () => {
  const saved = website("5");
  await expect(syncSiteImages("https://hupuna.com", () => {})).rejects.toThrow("HTTP 403");
  expect(saved.some((s) => s.last)).toBe(false);
});

import { afterEach, expect, it, vi } from "vitest";
import { newestOnWebsite, notOnWebsite, uploadedAs, uploadStem } from "./website-images";

const image = { shot: "Hộp", alt: "Hộp đựng trà", generatedImageId: "a1b2c3d4", sectionIndex: 0 };

afterEach(() => vi.unstubAllGlobals());

it("lists only pictures that go into the article and are not on the website", () => {
  expect(notOnWebsite([
    image, { ...image, selected: false }, { ...image, pending: true }, { ...image, sectionIndex: undefined },
    { ...image, publishedUrl: "https://hupuna.com/a.webp" }, { ...image, generatedImageId: undefined },
  ])).toEqual([image]);
});

it("names the file after its alt and its own code", () => {
  expect(uploadStem(image, "hộp trà", 0)).toBe("hop-dung-tra-a1b2c3");
});

it("finds the uploaded file, also after WordPress or the user changed the rest of its name", () => {
  const on = (name: string) => ({ url: `https://hupuna.com/wp-content/uploads/2026/12/${name}`, width: 1200, height: 800 });
  const uploaded = on("ten-cu-a1b2c3-1.webp");
  expect(uploadedAs("hop-dung-tra-a1b2c3", [on("a1b2c3-khac.webp"), uploaded])).toBe(uploaded);
  expect(uploadedAs("hop-dung-tra-a1b2c3", [on("hop-dung-tra.webp")])).toBeUndefined();
});

it("reads the newest uploads with their size", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ source_url: "https://hupuna.com/a.webp", media_details: { width: 1200, height: 800, sizes: {} } }])));
  expect(await newestOnWebsite("https://hupuna.com")).toEqual([{ url: "https://hupuna.com/a.webp", width: 1200, height: 800 }]);
});

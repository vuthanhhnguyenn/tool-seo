import { expect, it } from "vitest";
import type { ExportPackage } from "@seo/shared";
import { packContents } from "./pack-contents";

const image = (part: object) => ({ alt: "Hộp gỗ đựng rượu mở nắp", ...part }) as ExportPackage["images"][number];

it("counts what WordPress will receive, not what was only suggested", () => {
  const html = '<p><a href="https://hupuna.com/a">a</a> <a href="https://vi.wikipedia.org/x" target="_blank" rel="noopener">b</a> <a href="https://f" target="_blank" rel="nofollow noopener">ảnh</a></p>';
  const got = packContents({ html, focusKeyword: "hộp gỗ đựng rượu", images: [image({}), image({ alt: "Chai vang", publishedUrl: "https://hupuna.com/a.webp" })] });
  expect(got).toEqual({ internal: 1, external: 1, images: 1, focusAlt: false });
  expect(packContents({ html: "", focusKeyword: "hộp gỗ đựng rượu", images: [image({ referenceUrl: "https://hupuna.com/a.webp" })] }).focusAlt).toBe(true);
});

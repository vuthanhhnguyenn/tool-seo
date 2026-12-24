import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ImageCandidates } from "./image-candidates";

const image = (n: number) => ({
  url: null, freeImageId: `pexels:${n}`, previewUrl: `https://p/${n}.jpg`, title: `Hộp gỗ ${n}`,
  source: "Pexels", creator: `Minh ${n}`, license: "Pexels", sourceUrl: `https://p/${n}`,
});

it("shows who made the picture being looked at and lets the person take it", () => {
  const html = renderToStaticMarkup(
    <ImageCandidates candidates={[image(1), image(2)]} chosen={1} disabled={false} onChoose={() => {}} onUse={() => {}} />);
  expect(html).toContain("Pexels, Minh 2</a></p>");
  expect(html).not.toContain("Minh 1");
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  expect(html).toContain("Dùng ảnh này");
});

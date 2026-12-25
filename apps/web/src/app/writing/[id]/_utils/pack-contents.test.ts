import { expect, it } from "vitest";
import type { ExportPackage } from "@seo/shared";
import { focusKeywords, fullHtml, packContents, rankMathChecks } from "./pack-contents";

const image = (part: object) => ({ alt: "Hộp gỗ đựng rượu mở nắp", ...part }) as ExportPackage["images"][number];

it("counts what WordPress will receive, not what was only suggested", () => {
  const html = '<p><a href="https://hupuna.com/a">a</a> <a href="https://vi.wikipedia.org/x" target="_blank" rel="noopener">b</a> <a href="https://f" target="_blank" rel="nofollow noopener">ảnh</a></p>';
  const got = packContents({ html, sourcesHtml: "", focusKeyword: "hộp gỗ đựng rượu", images: [image({}), image({ alt: "Chai vang", publishedUrl: "https://hupuna.com/a.webp" })] });
  expect(got).toEqual({ internal: 1, external: 1, images: 1, focusAlt: false });
  expect(packContents({ html: "", sourcesHtml: "", focusKeyword: "hộp gỗ đựng rượu", images: [image({ referenceUrl: "https://hupuna.com/a.webp" })] }).focusAlt).toBe(true);
});

const pack = (part: Partial<ExportPackage>) => ({
  title: "Hộp gỗ đựng rượu: cách chọn", h1: "", meta: "Hộp gỗ đựng rượu bền", slug: "hop-go-dung-ruou", focusKeyword: "hộp gỗ đựng rượu",
  secondaryKeywords: [], html: "", faq: [], faqHtml: "", faqSchema: "", relatedHtml: "", sourcesHtml: "", images: [], inbound: [], cluster: [], ...part,
}) as ExportPackage;

it("copies the whole article in the order it is read, schema last", () => {
  const all = pack({ html: "<p>bài</p>", faqHtml: "<h2>FAQ</h2>", sourcesHtml: "<h2>Nguồn</h2>\n", faqSchema: "<script>x</script>" });
  expect(fullHtml(all)).toBe("<p>bài</p>\n<h2>FAQ</h2>\n<h2>Nguồn</h2>\n<script>x</script>");
  expect(fullHtml(pack({ html: "<p>bài</p>" }))).toBe("<p>bài</p>");
});

it("gives Rank Math the main keyword and the four secondary ones used most", () => {
  const html = `<p>${"chữ ".repeat(500)}</p><p>hộp rượu đôi, hộp rượu đôi, hộp gỗ thông, túi rượu, khắc laser, nắp trượt</p>`;
  const got = focusKeywords(pack({ html, secondaryKeywords: ["không có trong bài", "Hộp gỗ đựng rượu", "hộp gỗ thông", "hộp rượu đôi", "túi rượu", "khắc laser", "nắp trượt"] }));
  expect(got).toEqual(["hộp gỗ đựng rượu", "hộp rượu đôi", "hộp gỗ thông", "túi rượu", "khắc laser"]);
});

it("leaves out a secondary keyword that would push the density too high", () => {
  const html = `<p>${"chữ ".repeat(300)}</p>${"<p>hộp gỗ đựng rượu</p>".repeat(3)}${"<p>túi rượu</p>".repeat(6)}<p>khắc laser</p>`;
  expect(focusKeywords(pack({ html, secondaryKeywords: ["túi rượu", "khắc laser"] }))).toEqual(["hộp gỗ đựng rượu", "khắc laser"]);
});

const states = (part: Partial<ExportPackage>) => rankMathChecks(pack(part)).filter((c) => c.state !== "ok").map((c) => `${c.state} ${c.label}`);

it("runs the Rank Math tests on what will be pasted", () => {
  const failed = states({ title: "Cách chọn loại hộp bền và đẹp để làm quà, hộp gỗ đựng rượu", html: `<p>${"chữ ".repeat(130)}</p><h2>Mục</h2><p>hộp gỗ đựng rượu</p>` });
  for (const label of ["Từ khóa chính ở nửa đầu Title SEO", "Title SEO có con số", "Từ khóa chính ở 10% đầu bài", "Từ khóa chính trong H2 hoặc H3", "1 đoạn dài hơn 120 từ"])
    expect(failed).toContain(`no ${label}`);
});

it("passes a complete article, and gives a shorter one part of the points", () => {
  const picture = image({ alt: "hộp gỗ đựng rượu", publishedUrl: "https://hupuna.com/a.webp" });
  const body = (parts: number) => `<p>Hộp gỗ đựng rượu bền.</p><h2>Chọn hộp gỗ đựng rượu &amp; túi</h2>${`<p>${"chữ ".repeat(76)}hộp gỗ đựng rượu</p>`.repeat(parts)}<a href="https://hupuna.com/a">a</a>`;
  const sourcesHtml = '<ul><li><a href="https://x" target="_blank" rel="noopener">x</a></li></ul>';
  const good = { title: "Hộp gỗ đựng rượu: 5 cách chọn", sourcesHtml, images: [picture, picture, picture, picture] };
  expect(states({ ...good, html: body(32) })).toEqual([]);
  expect(states({ ...good, html: body(12), images: [picture] })).toEqual(["part 973 từ (đủ điểm từ 2.500 từ)", "part 1 ảnh (đủ điểm từ 4 ảnh)"]);
});

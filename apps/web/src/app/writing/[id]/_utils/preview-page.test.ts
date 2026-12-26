import type { ExportPackage } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { contentsLabel, outlineOf, previewBody, previewPage } from "./preview-page";

const pack = {
  title: "Title SEO", h1: "Thùng <b>carton</b>", html: "<p>Mở đầu</p><h2>Một</h2><p>A <a href=\"/x\">x</a></p><table><tr><td>1</td></tr></table><h2>Hai &amp; ba</h2><p>B</p>",
  faqHtml: "<h2>Câu hỏi</h2><h3>Vì sao?</h3>", sourcesHtml: "",
  images: [
    { shot: "s", alt: "Bìa", sectionIndex: -1, generatedImageId: "a", selected: true },
    { shot: "s", alt: "Ảnh hai", sectionIndex: 1, placement: "top", generatedImageId: "b", selected: true },
    { shot: "s", alt: "Bỏ", sectionIndex: 0, generatedImageId: "c", selected: false },
  ],
} as unknown as ExportPackage;

describe("preview of the article", () => {
  const body = previewBody(7, pack, [{ heading: "Một" }, { heading: "Hai & ba" }]);

  it("puts each picture where the article has it", () => {
    const order = ["Mở đầu", "/api/be/writing/articles/7/images/generated/a", "<h2>Một", "<h2>Hai", "generated/b", "<p>B", "Câu hỏi"].map((part) => body.indexOf(part));
    expect(order.every((at) => at > 0)).toBe(true);
    expect(order).toEqual([...order].sort((x, y) => x - y));
  });

  it("leaves out unselected pictures and escapes the heading", () => {
    expect(body).not.toContain("generated/c");
    expect(body).toContain("<h1>Thùng &lt;b&gt;carton&lt;/b&gt;</h1>");
  });

  it("lists the headings with what each part holds, in the order of their ids on the page", () => {
    const rows = outlineOf(body);
    expect(rows.map((row) => [row.level, row.text, contentsLabel(row)])).toEqual([
      [1, "Thùng <b>carton</b>", "1 ảnh"], [2, "Một", "1 bảng, 1 link"], [2, "Hai & ba", "1 ảnh"], [2, "Câu hỏi", ""], [3, "Vì sao?", ""],
    ]);
    expect(previewPage(body)).toContain('<h3 id="heading-4">Vì sao?');
  });
});

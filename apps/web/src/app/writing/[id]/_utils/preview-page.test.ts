import type { ExportPackage } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { previewPage } from "./preview-page";

const pack = {
  title: "Title SEO", h1: "Thùng <b>carton</b>", html: "<p>Mở đầu</p><h2>Một</h2><p>A</p><h2>Hai</h2><p>B</p>",
  faqHtml: "<h2>Câu hỏi</h2>", sourcesHtml: "",
  images: [
    { shot: "s", alt: "Bìa", sectionIndex: -1, generatedImageId: "a", selected: true },
    { shot: "s", alt: "Ảnh hai", sectionIndex: 1, placement: "top", generatedImageId: "b", selected: true },
    { shot: "s", alt: "Bỏ", sectionIndex: 0, generatedImageId: "c", selected: false },
  ],
} as unknown as ExportPackage;

describe("previewPage", () => {
  const page = previewPage(7, pack, [{ heading: "Một" }, { heading: "Hai" }]);

  it("puts each picture where the article has it", () => {
    const order = ["Mở đầu", "/api/be/writing/articles/7/images/generated/a", "<h2>Một", "<h2>Hai", "generated/b", "<p>B", "Câu hỏi"].map((part) => page.indexOf(part));
    expect(order.every((at) => at > 0)).toBe(true);
    expect(order).toEqual([...order].sort((x, y) => x - y));
  });

  it("leaves out unselected pictures and escapes the heading", () => {
    expect(page).not.toContain("generated/c");
    expect(page).toContain("<h1>Thùng &lt;b&gt;carton&lt;/b&gt;</h1>");
  });
});

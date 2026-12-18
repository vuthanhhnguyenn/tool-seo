import { describe, expect, it } from "vitest";
import { insertLocalImagesIntoHtml } from "./embed-images";

describe("insertLocalImagesIntoHtml", () => {
  const sampleHtml = [
    "<p>Mở bài ngắn.</p>",
    "<h2>Màng PE là gì?</h2>",
    "<p>Đoạn mô tả mục 1.</p>",
    "<h2>Cách chọn khổ rộng</h2>",
    "<p>Đoạn mô tả mục 2.</p>",
  ].join("\n");

  it("places top image right after heading and bottom image at end of section", () => {
    const out = insertLocalImagesIntoHtml(
      sampleHtml,
      [
        { shot: "a", alt: "Ảnh đầu mục 1", sectionIndex: 0, placement: "top", generatedImageId: "img1", selected: true },
        { shot: "b", alt: "Ảnh cuối mục 2", sectionIndex: 1, placement: "bottom", generatedImageId: "img2", selected: true },
      ],
      { img1: "data:image/jpeg;base64,AAA", img2: "data:image/png;base64,BBB" },
    );

    expect(out.indexOf("<h2>Màng PE là gì?</h2>")).toBeLessThan(out.indexOf("data:image/jpeg;base64,AAA"));
    expect(out.indexOf("data:image/jpeg;base64,AAA")).toBeLessThan(out.indexOf("<p>Đoạn mô tả mục 1.</p>"));
    expect(out.indexOf("<p>Đoạn mô tả mục 2.</p>")).toBeLessThan(out.indexOf("data:image/png;base64,BBB"));
    expect(out).toContain('<p align="center" style="text-align: center;"><em>Ảnh đầu mục 1</em></p>');
  });

  it("inserts cover (-1) right after sapo and skips unselected or already-published images", () => {
    const out = insertLocalImagesIntoHtml(
      sampleHtml,
      [
        { shot: "c", alt: "Ảnh đại diện", sectionIndex: -1, generatedImageId: "c1", selected: true },
        { shot: "d", alt: "Đã bỏ chọn", sectionIndex: 0, generatedImageId: "d1", selected: false },
        { shot: "e", alt: "Đã lên WP", sectionIndex: 1, generatedImageId: "e1", publishedUrl: "https://hupuna.com/a.jpg", selected: true },
      ],
      { c1: "data:image/jpeg;base64,C1", d1: "data:image/jpeg;base64,D1", e1: "data:image/jpeg;base64,E1" },
    );
    expect(out.indexOf("<p>Mở bài ngắn.</p>")).toBeLessThan(out.indexOf("data:image/jpeg;base64,C1"));
    expect(out.indexOf("data:image/jpeg;base64,C1")).toBeLessThan(out.indexOf("<h2>Màng PE là gì?</h2>"));
    expect(out).not.toContain("data:image/jpeg;base64,D1");
    expect(out).not.toContain("data:image/jpeg;base64,E1");
  });

  it("uses custom caption separately from SEO alt when provided", () => {
    const out = insertLocalImagesIntoHtml(
      sampleHtml,
      [
        {
          shot: "a",
          alt: "Màng PE quấn pallet tại kho",
          caption: "Cuộn màng PE quấn tay dùng cho kiện hàng nhẹ",
          sectionIndex: 0,
          placement: "bottom",
          generatedImageId: "img1",
          selected: true,
        },
      ],
      { img1: "data:image/jpeg;base64,AAA" },
    );
    expect(out).toContain('alt="Màng PE quấn pallet tại kho"');
    expect(out).toContain('<p align="center" style="text-align: center;"><em>Cuộn màng PE quấn tay dùng cho kiện hàng nhẹ</em></p>');
  });
});

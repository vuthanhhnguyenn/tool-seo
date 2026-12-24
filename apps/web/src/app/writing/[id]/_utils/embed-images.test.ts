import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchImageDataUrls, insertLocalImagesIntoHtml } from "./embed-images";

describe("insertLocalImagesIntoHtml", () => {
  const sampleHtml = [
    "<p>Mở bài ngắn.</p>",
    "<h2>Màng PE là gì?</h2>",
    "<p>Đoạn mô tả mục 1.</p>",
    "<h2>Cách chọn khổ rộng</h2>",
    "<p>Đoạn mô tả mục 2.</p>",
  ].join("\n");

  const sections = [{ heading: "Màng PE là gì?" }, { heading: "Cách chọn khổ rộng" }];

  it("places top image right after heading and bottom image at end of section", () => {
    const out = insertLocalImagesIntoHtml(
      sampleHtml,
      [
        { shot: "a", alt: "Ảnh đầu mục 1", sectionIndex: 0, placement: "top", generatedImageId: "img1", selected: true },
        { shot: "b", alt: "Ảnh cuối mục 2", sectionIndex: 1, placement: "bottom", generatedImageId: "img2", selected: true },
      ],
      { img1: "data:image/jpeg;base64,AAA", img2: "data:image/png;base64,BBB" },
      sections,
    );

    expect(out.indexOf("<h2>Màng PE là gì?</h2>")).toBeLessThan(out.indexOf("data:image/jpeg;base64,AAA"));
    expect(out.indexOf("data:image/jpeg;base64,AAA")).toBeLessThan(out.indexOf("<p>Đoạn mô tả mục 1.</p>"));
    expect(out.indexOf("<p>Đoạn mô tả mục 2.</p>")).toBeLessThan(out.indexOf("data:image/png;base64,BBB"));
    expect(out).toContain('<p class="has-text-align-center text-center" align="center" style="text-align: center;"><em>Ảnh đầu mục 1</em></p>');
  });

  it("inserts cover (-1) right after sapo and skips unselected or already-published images", () => {
    const out = insertLocalImagesIntoHtml(
      sampleHtml,
      [
        { shot: "c", alt: "Ảnh đại diện", sectionIndex: -1, generatedImageId: "c1", selected: true },
        { shot: "p", alt: "Chờ duyệt", sectionIndex: 0, generatedImageId: "p1", pending: true },
        { shot: "d", alt: "Đã bỏ chọn", sectionIndex: 0, generatedImageId: "d1", selected: false },
        { shot: "e", alt: "Đã lên WP", sectionIndex: 1, generatedImageId: "e1", publishedUrl: "https://hupuna.com/a.jpg", selected: true },
      ],
      { p1: "data:image/jpeg;base64,PP1", c1: "data:image/jpeg;base64,C1", d1: "data:image/jpeg;base64,D1", e1: "data:image/jpeg;base64,E1" },
      sections,
    );
    expect(out.indexOf("<p>Mở bài ngắn.</p>")).toBeLessThan(out.indexOf("data:image/jpeg;base64,C1"));
    expect(out.indexOf("data:image/jpeg;base64,C1")).toBeLessThan(out.indexOf("<h2>Màng PE là gì?</h2>"));
    expect(out).not.toContain("PP1");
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
      sections,
    );
    expect(out).toContain('alt="Màng PE quấn pallet tại kho"');
    expect(out).toContain('<p class="has-text-align-center text-center" align="center" style="text-align: center;"><em>Cuộn màng PE quấn tay dùng cho kiện hàng nhẹ</em></p>');
  });

  it("does not count headings inside a section's text as sections", () => {
    const html = "<h2>A &amp; &quot;B&quot;</h2>\n<p>x</p>\n<h3>Mục con</h3>\n<p>y</p>\n<h2>C</h2>\n<p>z</p>";
    const out = insertLocalImagesIntoHtml(
      html,
      [
        { shot: "a", alt: "a", sectionIndex: 0, placement: "bottom", generatedImageId: "a" },
        { shot: "c", alt: "c", sectionIndex: 1, placement: "top", generatedImageId: "c" },
      ],
      { a: "data:A", c: "data:C" },
      [{ heading: 'A & "B"' }, { heading: "C" }],
    );
    const order = ["<p>y</p>", "data:A", "<h2>C</h2>", "data:C", "<p>z</p>"].map((part) => out.indexOf(part));
    expect(order).toEqual([...order].sort((x, y) => x - y));
    expect(order.every((at) => at >= 0)).toBe(true);
  });

  it("keeps an image whose section is not found", () => {
    const out = insertLocalImagesIntoHtml(sampleHtml, [{ shot: "a", alt: "a", sectionIndex: 4, generatedImageId: "a" }], { a: "data:A" }, sections);
    expect(out).toContain("data:A");
  });
});

describe("fetchImageDataUrls", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("counts images that cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockRejectedValueOnce(new TypeError("fetch failed")));
    const image = (id: string) => ({ shot: id, alt: id, sectionIndex: 0, generatedImageId: id });
    expect(await fetchImageDataUrls(1, [image("a"), image("b")])).toEqual({ dataUrls: {}, missing: 2 });
  });
});

import { describe, expect, it } from "vitest";
import { markdownToHtml, parseWrittenArticle } from "./article-markdown";

describe("markdownToHtml", () => {
  it("renders headings, lists, tables, links and bold", () => {
    const html = markdownToHtml(
      "## Chọn **màng PE**\n\nĐọc [bảng giá](https://hupuna.com/gia?a=1&b=2) trước.\nCùng đoạn.\n\n- Một\n- Hai\n\n1. A\n\n2. B\n\n| Loại | Dày |\n|---|---|\n| Tay | 17 |",
    );
    expect(html).toBe(
      '<h2>Chọn <strong>màng PE</strong></h2>\n<p>Đọc <a href="https://hupuna.com/gia?a=1&amp;b=2">bảng giá</a> trước. Cùng đoạn.</p>\n<ul><li>Một</li><li>Hai</li></ul>\n<ol><li>A</li><li>B</li></ol>\n<table><thead><tr><th>Loại</th><th>Dày</th></tr></thead><tbody><tr><td>Tay</td><td>17</td></tr></tbody></table>',
    );
  });

  it("escapes HTML and never links to a script", () => {
    const html = markdownToHtml('<img src=x onerror=alert(1)> [x](javascript:alert(1)) `<b>` [y](https://a.vn/"onclick="z)');
    expect(html).not.toMatch(/<img|<b>|href="javascript|"onclick/);
  });

  it("keeps unfinished markers readable and finishes on odd input", () => {
    expect(markdownToHtml("**chưa xong")).toBe("<p>**chưa xong</p>");
    expect(markdownToHtml("5 * 3 * 2")).toBe("<p>5 * 3 * 2</p>");
    for (const text of ["|", "| a |\n|", "```\nx", ">", "#", "- ", "1.", "a | b\n---"]) expect(() => markdownToHtml(text)).not.toThrow();
  });
});

const ARTICLE = `Đây là bài:

---
title: "Màng PE quấn hàng: cách chọn đúng loại"
meta: Cách chọn màng PE.
slug: mang-pe-quan-hang
---
# Màng PE quấn hàng

Mở bài về màng PE, xem [màng PE quấn tay](https://hupuna.com/mang-pe).

## Phân loại
Có hai loại.

### Quấn máy
Đọc [tiêu chuẩn](https://nothupuna.com/x).

## Câu hỏi thường gặp
### Dày bao nhiêu?
Tùy hàng.
`;

describe("parseWrittenArticle", () => {
  it("splits meta, sections, FAQ and links", () => {
    const article = parseWrittenArticle(ARTICLE)!;
    expect(article).toMatchObject({
      title: "Màng PE quấn hàng: cách chọn đúng loại",
      meta: "Cách chọn màng PE.",
      slug: "mang-pe-quan-hang",
      h1: "Màng PE quấn hàng",
      intro: "Mở bài về màng PE, xem màng PE quấn tay.",
      sections: [
        { heading: "Phân loại", level: 2, text: "Có hai loại." },
        { heading: "Quấn máy", level: 3, text: "Đọc tiêu chuẩn." },
      ],
      faq: [{ question: "Dày bao nhiêu?", answer: "Tùy hàng." }],
      links: [
        { sectionIndex: -1, anchor: "màng PE quấn tay", kind: "internal" },
        { sectionIndex: 1, anchor: "tiêu chuẩn", kind: "external" },
      ],
    });
    expect(article.body.startsWith("Mở bài")).toBe(true);
    expect(article.body).toContain("## Câu hỏi thường gặp");
  });

  it("reads title2 and title3 when present and falls back to title otherwise", () => {
    const withThree = parseWrittenArticle(
      "---\ntitle: Tiêu đề một\ntitle2: Tiêu đề hai\ntitle3: Tiêu đề ba\nmeta: M\nslug: s\n---\n# H\n\nMở.\n\n## Mục\nNội dung.",
    );
    expect(withThree?.titles).toEqual(["Tiêu đề một", "Tiêu đề hai", "Tiêu đề ba"]);
    expect(parseWrittenArticle(ARTICLE)?.titles).toEqual([
      "Màng PE quấn hàng: cách chọn đúng loại",
      "Màng PE quấn hàng: cách chọn đúng loại",
      "Màng PE quấn hàng: cách chọn đúng loại",
    ]);
  });

  it("returns null for anything that is not an article", () => {
    expect(parseWrittenArticle("Bạn muốn viết về gì?")).toBeNull();
    expect(parseWrittenArticle("---\ntitle: x\n---\n# H1\nchưa có mục")).toBeNull();
    expect(parseWrittenArticle("---\ntitle: đang viết")).toBeNull();
  });
});

describe("pictures and outside links of an article", () => {
  it("takes picture lines out of the text and keeps their section", () => {
    const article = parseWrittenArticle(
      "---\ntitle: T\nmeta: M\nslug: s\n---\n# H\n\nMở bài.\n\n![Thùng carton đóng hàng](anh: thùng mở nắp trên bàn)\n\n## Mục A\n\nChữ [băng dính](https://vi.wikipedia.org/wiki/HDPE).\n\n![Alt hai](ảnh: tay kéo băng dính (cận cảnh))\n\nHết.",
    );
    expect(article?.intro).toBe("Mở bài.");
    expect(article?.body).not.toContain("![");
    expect(article?.sections[0].text).toBe("Chữ băng dính.\n\nHết.");
    expect(article?.links[0].kind).toBe("external");
    expect(article?.images).toEqual([
      { sectionIndex: -1, alt: "Thùng carton đóng hàng", shot: "thùng mở nắp trên bàn" },
      { sectionIndex: 0, alt: "Alt hai", shot: "tay kéo băng dính (cận cảnh)" },
    ]);
  });
});

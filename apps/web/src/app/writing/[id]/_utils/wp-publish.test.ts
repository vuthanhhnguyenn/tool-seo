import { describe, expect, it } from "vitest";
import type { ExportPackage } from "@seo/shared";
import { buildWpPostPayload, normalizeWpSiteUrl } from "./wp-publish";

describe("normalizeWpSiteUrl", () => {
  it("strips /wp-admin and keeps clean HTTPS origin", () => {
    expect(normalizeWpSiteUrl("https://xopnobochang.com/wp-admin/")).toBe("https://xopnobochang.com");
    expect(normalizeWpSiteUrl("xopnobochang.com/wp-admin/profile.php")).toBe("https://xopnobochang.com");
  });

  it("rejects non-HTTPS URLs", () => {
    expect(() => normalizeWpSiteUrl("http://xopnobochang.com")).toThrow(/HTTPS/);
  });
});

describe("buildWpPostPayload", () => {
  const pack: ExportPackage = {
    title: "Xốp nổ bọc hàng: 5 tiêu chí chọn đúng cỡ",
    h1: "Xốp nổ bọc hàng là gì và cách chọn khổ phù hợp",
    meta: "Hướng dẫn chọn xốp nổ bọc hàng 2 lớp, 3 lớp đúng khổ cho hàng dễ vỡ.",
    slug: "xop-no-boc-hang",
    focusKeyword: "xốp nổ bọc hàng",
    secondaryKeywords: ["màng xốp hơi"],
    html: `<p>Mở bài về xốp nổ bọc hàng và màng xốp hơi ${"đóng gói vận chuyển an toàn chống va đập cho nhiều loại sản phẩm khác nhau ".repeat(8)}</p><h2>Phân loại xốp nổ bọc hàng</h2><p>Chi tiết phân loại.</p>`,
    faq: [],
    faqHtml: "<h2>Câu hỏi thường gặp</h2><h3>Dùng mấy lớp?</h3><p>2 lớp hoặc 3 lớp.</p>",
    sourcesHtml: "",
    faqSchema: '<script type="application/ld+json">{"@type":"FAQPage"}</script>',
    images: [
      {
        shot: "cuộn xốp nổ",
        alt: "Cuộn xốp nổ bọc hàng tại kho",
        sectionIndex: -1,
        generatedImageId: "img1",
      },
    ],
    inbound: [],
    cluster: [],
  };

  it("embeds uploaded image URLs and fills Rank Math meta fields", () => {
    const payload = buildWpPostPayload({
      pack,
      sections: [{ heading: "Phân loại xốp nổ bọc hàng" }],
      uploadedUrls: { img1: "https://xopnobochang.com/wp-content/uploads/xop-no.webp" },
      replacedUrls: {},
      featuredMediaId: 99,
      categoryId: 1,
      status: "draft",
    });

    expect(payload.title).toBe(pack.h1);
    expect(payload.slug).toBe("xop-no-boc-hang");
    expect(payload.status).toBe("draft");
    expect(payload.featured_media).toBe(99);
    expect(payload.categories).toEqual([1]);
    expect(payload.content).toContain("https://xopnobochang.com/wp-content/uploads/xop-no.webp");
    expect(payload.content).toContain("FAQPage");
    expect(payload.meta).toEqual({
      rank_math_title: pack.title,
      rank_math_description: pack.meta,
      rank_math_focus_keyword: "xốp nổ bọc hàng, màng xốp hơi",
    });
  });
});

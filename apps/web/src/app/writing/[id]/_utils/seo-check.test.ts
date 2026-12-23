import type { DraftDoc } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { seoCheck } from "./seo-check";

const words = (n: number) => Array.from({ length: n }, (_, i) => `từ${i}`).join(" ");

const doc = (over: Partial<DraftDoc["draft"]> = {}, links: DraftDoc["links"] = [
  { sectionIndex: 0, anchor: "thùng carton", url: "https://hupuna.com/thung-carton/", kind: "internal" },
  { sectionIndex: 0, anchor: "từ1", url: "https://vi.wikipedia.org/wiki/HDPE", kind: "external" },
]): DraftDoc => ({
  draft: {
    title: "Thùng carton giá rẻ cho shop online: cách chọn đúng cỡ",
    meta: `Chọn thùng carton theo cỡ và số lớp ${"a".repeat(90)}`,
    slug: "thung-carton",
    focusKeyword: "Thùng Carton",
    secondary: {},
    intro: `Thùng carton dùng để đóng hàng. ${words(60)}`,
    sections: [
      { heading: "Cách chọn thùng carton theo cỡ", level: 2, text: words(60), sourceIds: [] },
      { heading: "B", level: 3, text: `${words(60)}\n\nBạn chọn thùng carton theo hàng.`, sourceIds: [] },
    ],
    claims: [],
    ...over,
  },
  faq: [],
  incomplete: [],
  links,
});
const defaultImages = [{ alt: "Thùng carton 3 lớp đóng hàng", selected: true }];
const failed = (d: DraftDoc, images = defaultImages) => seoCheck(d, d.draft.focusKeyword, { images }).filter((c) => !c.ok).map((c) => c.id);

describe("seoCheck", () => {
  it("passes a well formed article", () => {
    expect(failed(doc())).toEqual([]);
  });
  it("finds a short title and a title not led by the keyword", () => {
    expect(failed(doc({ title: "Thùng carton giá rẻ cho shop online: cách chọn đ" }))).toEqual(["title-length"]);
    expect(failed(doc({ title: "Hướng dẫn chọn thùng carton giá rẻ cho shop online nhỏ" }))).toEqual(["title-start"]);
  });
  it("ignores case and accents when looking for the keyword", () => {
    expect(failed(doc({ focusKeyword: "thung carton" }))).toEqual([]);
  });
  it("finds a meta without the keyword", () => {
    expect(failed(doc({ meta: "b".repeat(130) }))).toEqual(["meta-keyword"]);
  });
  it("flags a keyword repeated too often", () => {
    const stuffed = doc({ intro: `Thùng carton ${"thùng carton ".repeat(6)}${words(50)}` });
    expect(failed(stuffed)).toEqual(["density"]);
  });
  it("asks for the keyword in the first and last paragraph and for a single H1", () => {
    expect(failed(doc({ intro: `${words(60)}\n\nThùng carton ở đoạn hai.` }))).toEqual(["intro-keyword"]);
    const sections = [{ heading: "Chọn thùng carton", level: 3 as const, text: `# Tiêu đề\n\nThùng carton thùng carton. ${words(100)}\n\n${words(100)}`, sourceIds: [] }];
    expect(failed(doc({ sections }))).toEqual(["one-h1", "heading-order"]);
  });
  it("flags a paragraph over 120 words but not a long list", () => {
    const text = (p: string) => doc({ intro: `Thùng carton đóng hàng.\n\n${p}` });
    expect(failed(text(words(121)))).toContain("paragraphs");
    expect(failed(text(`- ${words(121)}`))).not.toContain("paragraphs");
  });
  it("reports terms coverage and lists the missing terms per section", () => {
    const items = seoCheck(doc(), "Thùng Carton", { terms: [["sóng b", "định lượng"], ["sóng c"]] });
    const terms = items.find((i) => i.id === "terms");
    expect(terms?.detail).toBe("0/3");
    expect(terms?.ok).toBe(false);
    expect(terms?.missing).toEqual([
      { label: "Cách chọn thùng carton theo cỡ", items: ["sóng b", "định lượng"] },
      { label: "B", items: ["sóng c"] },
    ]);
  });
  it("counts a term covered with different case and accents, and passes a half-covered section", () => {
    const d = doc({
      sections: [
        { heading: "A", level: 2, text: "Thùng dùng Sóng B rất tốt.", sourceIds: [] },
        { heading: "B", level: 3, text: words(60), sourceIds: [] },
      ],
    });
    const items = seoCheck(d, d.draft.focusKeyword, { terms: [["sóng b", "định lượng"], []] });
    const terms = items.find((i) => i.id === "terms");
    expect(terms?.detail).toBe("1/2");
    expect(terms?.ok).toBe(true);
    expect(terms?.missing).toEqual([{ label: "A", items: ["định lượng"] }]);
  });
  it("reports long-tail keywords used in the article", () => {
    const items = seoCheck(doc(), "Thùng Carton", { longTail: ["thùng carton giá rẻ", "cách chọn thùng carton"] });
    const longTail = items.find((i) => i.id === "long-tail");
    expect(longTail?.detail).toBe("0/2");
    expect(longTail?.ok).toBe(false);
    expect(longTail?.missing).toEqual([{ label: "Chưa dùng trong bài", items: ["thùng carton giá rẻ", "cách chọn thùng carton"] }]);
  });
  it("counts a long-tail keyword present anywhere in the body and passes at >=60% coverage", () => {
    const d = doc({ intro: `Cách chọn thùng carton và thùng carton giá rẻ cho shop mới mua thùng carton. ${words(60)}` });
    const items = seoCheck(d, d.draft.focusKeyword, {
      longTail: ["cách chọn thùng carton", "thùng carton giá rẻ", "mua thùng carton", "thùng carton 5 lớp", "thùng carton chuyển nhà"],
    });
    const longTail = items.find((i) => i.id === "long-tail");
    expect(longTail?.detail).toBe("3/5");
    expect(longTail?.ok).toBe(true);
    expect(longTail?.missing).toEqual([{ label: "Chưa dùng trong bài", items: ["thùng carton 5 lớp", "thùng carton chuyển nhà"] }]);
  });
  it("passes the two new rows when the article has no keyword set", () => {
    expect(failed(doc())).toEqual([]);
  });
  it("evaluates separate H1 independently from SEO title", () => {
    expect(failed(doc({ h1: "Hướng dẫn chọn thùng carton đóng hàng chuẩn kích thước tại xưởng Hupuna" }))).toEqual([]);
    expect(failed(doc({ h1: "Hướng dẫn chọn bao bì đóng gói cho shop online" }))).toEqual(["h1-keyword"]);
  });
  it("checks slug length and keyword, subheading keyword, internal links, and image alt keyword", () => {
    expect(failed(doc({ slug: "bao-bi-dong-goi" }))).toEqual(["slug-seo"]);
    expect(failed(doc({ slug: `thung-carton-${"a".repeat(70)}` }))).toEqual(["slug-seo"]);
    expect(failed(doc({
      sections: [
        { heading: "Chọn theo cỡ", level: 2, text: words(60), sourceIds: [] },
        { heading: "Lưu ý", level: 3, text: `${words(60)}\n\nBạn chọn thùng carton theo hàng.`, sourceIds: [] },
      ],
    }))).toEqual(["subheading-keyword"]);
    expect(failed(doc({}, []))).toEqual(["internal-link", "external-link"]);
    expect(failed(doc({}, [{ sectionIndex: 0, anchor: "ngoài", url: "https://example.com", kind: "external" }]))).toEqual(["internal-link"]);
    expect(failed(doc({}, [{ sectionIndex: 0, anchor: "thùng carton", url: "https://hupuna.com/thung-carton/", kind: "internal" }]))).toEqual(["external-link"]);
    expect(failed(doc(), [])).toEqual(["image-alt-keyword"]);
    expect(failed(doc(), [{ alt: "Ảnh kho hàng", selected: true }])).toEqual(["image-alt-keyword"]);
    expect(failed(doc(), [{ alt: "Thùng carton 3 lớp", selected: false }])).toEqual(["image-alt-keyword"]);
  });
});

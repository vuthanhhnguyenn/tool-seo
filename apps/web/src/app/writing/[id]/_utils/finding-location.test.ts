import type { DraftDoc, FindingDto } from "@seo/shared";
import { describe, expect, it, vi } from "vitest";
import { draftFields, focusLocation, locate, nextHit, type Location } from "./finding-location";

const finding = (overrides: Partial<FindingDto> = {}): FindingDto => ({
  ruleId: "WR-24", level: "H", message: "Cần kiểm tra câu này.", ...overrides,
});

describe("locate", () => {
  it("keeps both occurrences selectable by their UTF-16 offsets", () => {
    const sentence = "Cần kiểm tra.";
    const prefix = "📦 ";
    const field = { name: "section", part: 0, index: 0, label: "Carton", text: prefix + sentence + " " + sentence };
    const hits = locate([field], finding({ quote: sentence }));

    expect(hits.map(hit => hit.start)).toEqual([prefix.length, prefix.length + sentence.length + 1]);
    expect(hits[nextHit(hits.length, 0, 1)].start).toBe(hits[1].start);
    expect(hits[nextHit(hits.length, 1, -1)].start).toBe(hits[0].start);
    expect(nextHit(2, 1, 1)).toBe(0);
    expect(nextHit(2, 0, -1)).toBe(1);
    expect(nextHit(0, 0, -1)).toBe(-1);
    expect(nextHit(2, -1, 1)).toBe(0);
    expect(nextHit(2, -1, -1)).toBe(1);
  });

  it("resolves the FAQ answer's exact row even when the quote is repeated", () => {
    const doc: DraftDoc = {
      draft: { title: "Carton", meta: "", slug: "carton", focusKeyword: "", secondary: {}, intro: "", sections: [], claims: [] },
      faq: [{ question: "Hỏi 1", answer: "Dùng hộp." }, { question: "Hỏi 2", answer: "📦 Dùng hộp." }],
      incomplete: [],
      links: [],
    };
    const quote = "Dùng hộp.";
    expect(locate(draftFields(doc), finding({
      quote, target: {
        field: "faqAnswer", index: 1, start: 3, end: 3 + quote.length,
        fingerprint: "0".repeat(64), context: { before: "📦 ", after: "" },
      },
    }))).toEqual([{
      name: "faqAnswer", part: "faq", index: 1, label: "Trả lời 2", text: "📦 Dùng hộp.",
      start: 3, end: 3 + quote.length,
    }]);
  });

  it("returns no hit for a stale legacy quote in a known field", () => {
    const title = { name: "title", part: "head", label: "Tiêu đề SEO", text: "Tiêu đề mới" } as const;
    expect(locate([title], finding({ ruleId: "OL-01", quote: "Tiêu đề cũ" }))).toEqual([]);
  });

  it("does not jump to a different occurrence at a stale target offset", () => {
    const quote = "Dùng hộp.";
    const field = { name: "section", part: 1, index: 1, label: "Carton", text: "B. " + quote + " A. " + quote };
    expect(locate([field], finding({
      quote, target: {
        field: "section", index: 1, start: 3, end: 3 + quote.length,
        fingerprint: "0".repeat(64), context: { before: "A. ", after: " B. " + quote },
      },
    }))).toEqual([]);
  });

  it("marks relaxed legacy matches as approximate and keeps their actual offsets", () => {
    const field = { name: "intro", part: -1, label: "Mở bài", text: "Dùng\n  hộp carton." };
    const [hit] = locate([field], finding({ quote: "Dùng hộp…" }));
    expect(hit).toMatchObject({ start: 0, end: "Dùng\n  hộp".length, approximate: true });
  });
});

describe("focusLocation", () => {
  it("selects the exact FAQ answer and scrolls the viewport once after it opens", () => {
    class Textarea {
      value = "📦 Dùng hộp.";
      clientTop = 1;
      clientHeight = 60;
      clientWidth = 240;
      scrollTop = 0;
      focus = vi.fn();
      setSelectionRange = vi.fn();
      getClientRects = vi.fn().mockReturnValueOnce([]).mockReturnValue([{}]);
      getBoundingClientRect = () => ({ top: 700 });
    }
    const answer = new Textarea();
    const querySelector = vi.fn((selector: string) => selector === '[data-jump="faqAnswer"][data-row="1"]' ? answer : null);
    const mirror = {
      style: { setProperty: vi.fn() },
      append: vi.fn(), remove: vi.fn(),
      getBoundingClientRect: () => ({ top: 0 }),
    };
    const range = { setStart: vi.fn(), setEnd: vi.fn(), getBoundingClientRect: () => ({ top: 20 }) };
    const scrollBy = vi.fn();
    vi.stubGlobal("HTMLTextAreaElement", Textarea);
    vi.stubGlobal("window", { innerHeight: 600, scrollBy });
    vi.stubGlobal("getComputedStyle", () => ({ top: "56px", getPropertyValue: () => "" }));
    vi.stubGlobal("document", {
      getElementById: (id: string) => id === "part-faq" ? { querySelector } : null,
      querySelector: (selector: string) => selector === ".reading-topbar" ? { offsetHeight: 48 } : null,
      createElement: () => mirror,
      createTextNode: (text: string) => text,
      body: { append: vi.fn() },
      createRange: () => range,
    });
    const hit: Location = {
      name: "faqAnswer", part: "faq", index: 1, label: "Trả lời 2", text: answer.value, start: 3, end: 12,
    };

    try {
      expect(focusLocation(hit)).toBe(false);
      expect(answer.focus).not.toHaveBeenCalled();
      expect(scrollBy).not.toHaveBeenCalled();

      expect(focusLocation(hit)).toBe(true);
      expect(answer.focus).toHaveBeenCalledWith({ preventScroll: true });
      expect(answer.setSelectionRange).toHaveBeenCalledWith(3, 12);
      expect(range.setStart).toHaveBeenCalledWith(answer.value + "\u200b", 3);
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 369, behavior: "instant" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("does not steal focus when the field changes before navigation", () => {
    class Input {
      value = "Vừa sửa";
      focus = vi.fn();
    }
    const input = new Input();
    vi.stubGlobal("HTMLInputElement", Input);
    vi.stubGlobal("HTMLTextAreaElement", class {});
    vi.stubGlobal("document", { getElementById: () => ({ querySelector: () => input }) });
    const hit: Location = { name: "title", part: "head", label: "Tiêu đề SEO", text: "Bản cũ", start: 0, end: 3 };

    try {
      expect(focusLocation(hit)).toBe(false);
      expect(input.focus).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

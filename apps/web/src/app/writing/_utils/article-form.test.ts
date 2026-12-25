import { WritingStyleSchema } from "@seo/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canApplyAutofill, canApplyPreview, fillUntouched, prepareArticle, trackWait, type ArticleForm } from "./article-form";

describe("article autofill", () => {
  it("preserves cleared and edited fields while filling untouched fields", () => {
    const current = { note: "", focus: "chủ đề", secondary: "" };
    expect(fillUntouched(current, { note: "ghi chú cũ", focus: "từ khóa khác", secondary: "từ phụ" }, new Set(["note", "focus"] as const)))
      .toEqual({ note: "", focus: "chủ đề", secondary: "từ phụ" });
  });

  it("ignores missing values and accepts explicit empty values", () => {
    expect(fillUntouched({ note: "ghi chú", focus: "chủ đề" }, { note: "", focus: undefined }, new Set()))
      .toEqual({ note: "", focus: "chủ đề" });
  });

  it("accepts only the latest request for the current topic", () => {
    expect(canApplyAutofill(2, 2, "cụm-a", "cụm-a")).toBe(true);
    expect(canApplyAutofill(1, 2, "cụm-a", "cụm-a")).toBe(false);
    expect(canApplyAutofill(2, 2, "cụm-a", "cụm-b")).toBe(false);
  });
});

describe("article creation", () => {
  it("keeps the entered content through a failed validation and retry", () => {
    const form: ArticleForm = {
      focusKeyword: "thùng carton",
      secondaryKeywords: ["thùng chuyển nhà"],
      questions: [],
      groupId: 7,
      intents: ["commercial"],
      intentLayout: "blocks",
      pageType: "blog",
      sourceUrl: null,
      researchMode: false,
      notes: "Ưu tiên hướng dẫn đóng gói",
      facts: "",
      competitorRunId: null,
      style: WritingStyleSchema.parse({}),
    };
    expect(prepareArticle({ ...form, focusKeyword: "" }, [7])).toMatchObject({ ok: false, field: "focusKeyword" });
    expect(prepareArticle(form, [7])).toMatchObject({
      ok: true,
      data: { focusKeyword: form.focusKeyword, secondaryKeywords: form.secondaryKeywords, notes: form.notes, groupId: 7 },
    });
    // The group is optional, and one that is gone is dropped.
    expect(prepareArticle({ ...form, groupId: null }, [7])).toMatchObject({ ok: true, data: { groupId: 0 } });
    expect(prepareArticle(form, [])).toMatchObject({ ok: true, data: { groupId: 0 } });
    expect(prepareArticle(form)).toMatchObject({ ok: true, data: { groupId: 7 } });
  });

  it("ignores late previews when the user changes source or page type", () => {
    expect(canApplyPreview(1, 2, "https://hupuna.com/a", "https://hupuna.com/a", "rewrite")).toBe(false);
    expect(canApplyPreview(2, 2, "https://hupuna.com/a", "https://hupuna.com/b", "rewrite")).toBe(false);
    expect(canApplyPreview(2, 2, "https://hupuna.com/a", "https://hupuna.com/a", "blog")).toBe(false);
    expect(canApplyPreview(2, 2, "https://hupuna.com/a", "https://hupuna.com/a", "rewrite")).toBe(true);
  });
});

describe("wait timer", () => {
  afterEach(() => vi.useRealTimers());

  it("reports 0, 10 and 60 seconds and stops on cleanup", () => {
    vi.useFakeTimers();
    const report = vi.fn();
    const stop = trackWait(Date.now(), report);
    expect(report).toHaveBeenLastCalledWith(0);
    vi.advanceTimersByTime(10_000);
    expect(report).toHaveBeenLastCalledWith(10);
    vi.advanceTimersByTime(50_000);
    expect(report).toHaveBeenLastCalledWith(60);
    stop();
    vi.advanceTimersByTime(5_000);
    expect(report).toHaveBeenCalledTimes(61);
  });
});

import type { DraftDoc, RuleReportDto, Skip } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { aiFixCount, applyEvent, mergeUserEdits, missingCount, openBlocking, refineNotice, unwrittenParts, type StreamState } from "./draft-stream";

const saved: DraftDoc = {
  draft: {
    title: "Thùng carton giá rẻ cho shop online: cách chọn đúng cỡ",
    meta: "Chọn thùng carton theo cỡ và số lớp cho shop online, hướng dẫn đo và đặt thùng.",
    slug: "thung-carton",
    focusKeyword: "thùng carton",
    secondary: {},
    intro: "AI mở bài",
    sections: [
      { heading: "A", level: 2, text: "AI mục a", sourceIds: [] },
      { heading: "B", level: 2, text: "AI mục b", sourceIds: [] },
    ],
    claims: [],
  },
  faq: [],
  incomplete: [1],
  links: [],
};

describe("applyEvent", () => {
  it("routes interleaved deltas to the right sections", () => {
    let s: StreamState = {};
    s = applyEvent(s, { name: "section_start", index: 0 });
    s = applyEvent(s, { name: "section_start", index: 1 });
    s = applyEvent(s, { name: "delta", index: 1, text: "x" });
    s = applyEvent(s, { name: "delta", index: 0, text: "a" });
    s = applyEvent(s, { name: "delta", index: 0, text: "b" });
    s = applyEvent(s, { name: "section_end", index: 1, complete: true });
    s = applyEvent(s, { name: "section_end", index: 0, complete: true });
    expect(s[0]).toEqual({ text: "ab", state: "done" });
    expect(s[1]).toEqual({ text: "x", state: "done" });
  });
  it("marks a failed section incomplete and keeps its partial text", () => {
    let s: StreamState = {};
    s = applyEvent(s, { name: "section_start", index: 2 });
    s = applyEvent(s, { name: "delta", index: 2, text: "dở" });
    s = applyEvent(s, { name: "section_end", index: 2, complete: false });
    expect(s[2]).toEqual({ text: "dở", state: "incomplete" });
  });
  it("keeps other sections untouched when one fails", () => {
    let s: StreamState = {};
    s = applyEvent(s, { name: "section_start", index: 0 });
    s = applyEvent(s, { name: "section_start", index: 1 });
    s = applyEvent(s, { name: "delta", index: 0, text: "nguyên" });
    s = applyEvent(s, { name: "section_end", index: 1, complete: false });
    s = applyEvent(s, { name: "section_end", index: 0, complete: true });
    expect(s[0]).toEqual({ text: "nguyên", state: "done" });
    expect(s[1]).toEqual({ text: "", state: "incomplete" });
  });
  it("ignores events it does not know", () => {
    const s: StreamState = { 0: { text: "a", state: "writing" } };
    expect(applyEvent(s, { name: "status" })).toBe(s);
  });
});

describe("mergeUserEdits", () => {
  it("keeps user text only for edited indexes", () => {
    const merged = mergeUserEdits(saved, { 0: "người dùng sửa a", [-1]: "người dùng mở bài" });
    expect(merged.draft.intro).toBe("người dùng mở bài");
    expect(merged.draft.sections[0].text).toBe("người dùng sửa a");
    expect(merged.draft.sections[1].text).toBe("AI mục b");
    expect(merged.incomplete).toEqual([1]);
  });
  it("clears incomplete for an edited part that now has text", () => {
    expect(mergeUserEdits(saved, { 1: "người dùng sửa b" }).incomplete).toEqual([]);
  });
  it("keeps incomplete when the edit is blank", () => {
    expect(mergeUserEdits(saved, { 1: "   " }).incomplete).toEqual([1]);
  });
  it("returns the same document when nothing was edited", () => {
    expect(mergeUserEdits(saved, {})).toEqual(saved);
  });
});

describe("aiFixCount", () => {
  const report: RuleReportDto = {
    ruleSetVersion: "v1",
    passed: false,
    findings: [
      { ruleId: "WR-60", level: "H", quote: "giá 50.000đ", message: "Giá không có trong facts" },
      { ruleId: "WR-24", level: "H", quote: "[CẦN BỔ SUNG: giá]", message: "Còn chỗ cần bổ sung" },
      { ruleId: "WR-17", level: "H", message: "Từ khóa chính không có trong 100 từ đầu" },
      { ruleId: "OL-01", level: "H", quote: saved.draft.title, message: "Title dài" },
      { ruleId: "WR-31", level: "H", quote: saved.draft.meta, message: "Lỗi trong meta" },
      { ruleId: "WR-61", level: "H", quote: "Hupuna hàng đầu", message: "Tuyên bố về Hupuna" },
      { ruleId: "WR-03", level: "W", message: "Mục dài" },
    ],
  };
  const skips: Skip[] = [{ ruleId: "WR-61", quote: "Hupuna hàng đầu", reason: "đã kiểm chứng" }];

  it("counts open H findings the AI can fix, without WR-24, title, meta or passed ones", () => {
    expect(aiFixCount(report, skips, saved.draft)).toBe(2);
  });
  it("is zero without a report", () => {
    expect(aiFixCount(null, [], saved.draft)).toBe(0);
  });
  it("is zero when every H finding is passed", () => {
    const all: Skip[] = report.findings
      .filter((f) => f.level === "H")
      .map((f) => ({ ruleId: f.ruleId, quote: f.quote ?? null, reason: "đã kiểm chứng" }));
    expect(aiFixCount(report, all, saved.draft)).toBe(0);
  });
});

describe("missingCount", () => {
  it("counts every [CẦN BỔ SUNG] placeholder in the article", () => {
    const doc: DraftDoc = {
      ...saved,
      draft: {
        ...saved.draft,
        intro: "Giá [CẦN BỔ SUNG: giá] và [CẦN BỔ SUNG: phí ship]",
        sections: [{ heading: "A", level: 2, text: "Bảo hành [CẦN BỔ SUNG: thời hạn]", sourceIds: [] }],
      },
    };
    expect(missingCount(doc)).toBe(3);
  });
  it("is zero without a document or placeholders", () => {
    expect(missingCount(null)).toBe(0);
    expect(missingCount(saved)).toBe(0);
  });
});

describe("refineNotice", () => {
  it("is empty when the AI edited nothing", () => {
    expect(refineNotice(0)).toBe("");
  });
  it("tells how many places were edited and how to go back", () => {
    const notice = refineNotice(3);
    expect(notice).toContain("3 chỗ");
    expect(notice).toContain("Lịch sử bản");
  });
});

describe("openBlocking", () => {
  it("keeps H and B findings that were not passed", () => {
    const report: RuleReportDto = {
      ruleSetVersion: "v1",
      passed: false,
      findings: [
        { ruleId: "WR-60", level: "H", quote: "giá 50.000đ", message: "Giá" },
        { ruleId: "WR-06", level: "B", message: "Lỗi cũ" },
        { ruleId: "WR-61", level: "H", quote: "Hupuna hàng đầu", message: "Tuyên bố" },
        { ruleId: "WR-03", level: "W", message: "Gợi ý" },
      ],
    };
    const skips: Skip[] = [{ ruleId: "WR-61", quote: "Hupuna hàng đầu", reason: "đã kiểm chứng" }];
    expect(openBlocking(report, skips).map((f) => f.ruleId)).toEqual(["WR-60", "WR-06"]);
    expect(openBlocking(null, [])).toEqual([]);
  });
});
describe("unwrittenParts", () => {
  it("names the missing parts in reading order, the questions last", () => {
    expect(unwrittenParts({ ...saved, incomplete: [1, -1], faq: [{ question: "Hỏi?", answer: " " }] })).toEqual(["Mở bài", "B", "Câu hỏi thường gặp"]);
    expect(unwrittenParts({ ...saved, incomplete: [], faq: [{ question: "Hỏi?", answer: "Đáp." }] })).toEqual([]);
    expect(unwrittenParts(null)).toEqual([]);
  });
});

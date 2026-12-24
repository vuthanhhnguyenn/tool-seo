import { describe, expect, it } from "vitest";
import { clock, duration, pastLabel, pushTrail, toTrail } from "./trail";

describe("pushTrail", () => {
  it("keeps one line for a count that goes up, with the time it began", () => {
    let trail = pushTrail([], "Đang lọc, xong 1/7 lô", 10);
    trail = pushTrail(trail, "Đang lọc, xong 2/7 lô", 20);
    expect(trail).toEqual([{ label: "Đang lọc, xong 2/7 lô", at: 10 }]);
    expect(pushTrail(trail, "Đang lọc, xong 2/7 lô", 30)).toBe(trail);
    expect(pushTrail(trail, "Đang gom cụm 90 từ", 30)).toHaveLength(2);
  });

  it("does not grow when two lines take turns", () => {
    const said = ["Đang viết cụm 1/2", "Đã xong 1/6 phần", "Đang viết cụm 2/2", "Đã xong 2/6 phần"];
    expect(said.reduce((trail, label, i) => pushTrail(trail, label, i), pushTrail([], "Bắt đầu", 0)).map((t) => t.label)).toEqual(["Bắt đầu", "Đang viết cụm 2/2", "Đã xong 2/6 phần"]);
  });

  it("says what is over in the past", () => {
    expect(["Đang lấy gợi ý…", "AI đang lọc 9 từ", "Đã gom cụm"].map(pastLabel)).toEqual(["Lấy gợi ý", "AI lọc 9 từ", "Đã gom cụm"]);
  });

  it("reads the log of a run", () => {
    expect(toTrail([{ at: "2026-12-24T00:00:00Z", label: "Lọc 1" }, { at: "2026-12-24T00:00:05Z", label: "Lọc 2" }])).toEqual([
      { label: "Lọc 2", at: Date.parse("2026-12-24T00:00:00Z") },
    ]);
  });
});

describe("times", () => {
  it("reads naturally", () => {
    expect([400, 8_000, 60_000, 72_000].map(duration)).toEqual(["", "8 giây", "1 phút", "1 phút 12 giây"]);
    expect(clock(72)).toBe("1:12");
  });
});

import { expect, it } from "vitest";
import type { FindingDto, RuleReportDto } from "@seo/shared";
import { plainQuote, reviewPoints } from "./review-points";

const report = (...findings: Partial<FindingDto>[]) =>
  ({ ruleSetVersion: "v1", passed: false, findings: findings.map((f) => ({ level: "W", message: "", ...f })) }) as RuleReportDto;

it("puts what blocks first and leaves plain advice out", () => {
  const points = reviewPoints(report(
    { ruleId: "WR-06", message: "Câu hơi dài", quote: "a" },
    { ruleId: "WR-62", message: 'Thông số cần kiểm: "60m"', quote: "dài 60m" },
    { ruleId: "WR-60", level: "H", message: "Giá không có nguồn", quote: "20.000đ" },
    { ruleId: "WR-24", level: "H", message: "Còn chỗ thiếu", quote: "[CẦN BỔ SUNG: giá]" },
  ), []);
  expect(points.map((p) => [p.kind, p.title])).toEqual([
    ["fix", "Giá không có nguồn"], ["missing", "Điền thông tin còn thiếu"], ["check", "Kiểm lại số liệu 60m"],
  ]);
});

it("shows a sentence once and drops what the user let pass", () => {
  const twice = report({ ruleId: "WR-62", quote: "x" }, { ruleId: "WR-62", quote: "x" }, { ruleId: "WR-60", level: "H", quote: "y" });
  const skip = { ruleId: "WR-60", quote: "y", reason: "đã kiểm" } as Parameters<typeof reviewPoints>[1][number];
  expect(reviewPoints(twice, [skip]).map((p) => p.kind)).toEqual(["check"]);
  expect(reviewPoints(null, [])).toEqual([]);
});

it("shows a quote without its Markdown marks", () => {
  expect(plainQuote("- Băng có **bản rộng 4,7cm**, dày **60 mic**")).toBe("Băng có bản rộng 4,7cm, dày 60 mic");
  expect(plainQuote("18.200 ÷ 72,8 = 250đ")).toBe("18.200 ÷ 72,8 = 250đ");
});

it("puts claims without a source first and joins what one sentence holds", () => {
  const points = reviewPoints(report(
    { ruleId: "WR-62", message: 'Thông số cần người duyệt kiểm (…, có trong nguồn đã đọc, nên mở nguồn so lại): "5mm"', quote: "dày 5mm" },
    { ruleId: "WR-62", message: 'Thông số cần người duyệt kiểm (…, chưa thấy trong nguồn nào đã đọc): "20kg"', quote: "chịu 20kg theo QCVN 12-1" },
    { ruleId: "WR-92", message: 'Tiêu chuẩn cần người duyệt kiểm (có trong nguồn đã đọc): "QCVN 12-1"', quote: "chịu 20kg theo QCVN 12-1" },
    { ruleId: "WR-85", level: "H", message: '"30%"', quote: "giảm 30%" },
  ), []);
  expect(points.filter((p) => p.kind === "check").map((p) => p.title)).toEqual([
    "Chưa thấy nguồn cho số liệu và quy chuẩn 20kg, QCVN 12-1", "Kiểm lại số liệu 5mm",
  ]);
});

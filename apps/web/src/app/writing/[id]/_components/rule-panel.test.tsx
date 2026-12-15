import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { RulePanel } from "./rule-panel";

test("shows blockers and automatic fixes above closed advice", () => {
  const html = renderToStaticMarkup(<RulePanel judge={async () => {}} autoFixed={{count: 4, ruleIds: ["WR-80"]}}
    report={{ruleSetVersion: "v1", passed: false, findings: [
      {ruleId: "WR-01", level: "H", message: "Lỗi chặn mẫu"},
      ...[1, 2, 3].map((n) => ({ruleId: "WR-" + n, level: "W" as const, message: "Gợi ý mẫu"})),
    ]}} />);
  expect(html).toContain("Lỗi chặn mẫu");
  expect(html).toContain("AI đã tự sửa 4 chỗ");
  expect(html).toMatch(/<details><summary[^>]*>.*?Gợi ý thêm \(3\)/);
  expect(html).not.toContain("Gợi ý mẫu");
});

test("omits automatic fixes when there is no summary", () => {
  expect(renderToStaticMarkup(<RulePanel judge={async () => {}} report={null} />)).not.toContain("AI đã tự sửa");
});

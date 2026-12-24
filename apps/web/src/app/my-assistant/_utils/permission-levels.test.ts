import { describe, expect, it } from "vitest";
import type { ClaudeAction, ClaudeActionGroup, ClaudeRisk } from "@seo/shared";
import { currentLevel, levelsOf, sectionsOf } from "./permission-levels";

const action = (risk: ClaudeRisk, granted: boolean): ClaudeAction => ({ id: `${risk}${granted}`, title: risk, risk, granted });
const labels = (risks: ClaudeRisk[]) => levelsOf(risks.map((r) => action(r, false))).map((l) => l.label);

describe("permission levels", () => {
  it("offers only the levels that differ", () => {
    expect(labels(["read", "write", "danger"])).toEqual(["Tắt", "Chỉ xem", "Xem và sửa", "Tất cả"]);
    expect(labels(["read", "paid"])).toEqual(["Tắt", "Chỉ xem", "Tất cả"]);
    expect(labels(["write"])).toEqual(["Tắt", "Bật"]);
  });

  it("names the level in use, or none after single choices", () => {
    expect(currentLevel([action("read", true), action("write", true), action("paid", false)])?.label).toBe("Xem và sửa");
    expect(currentLevel([action("read", false), action("write", true)])).toBeUndefined();
  });

  it("keeps a group it does not know", () => {
    const group = (id: string): ClaudeActionGroup => ({ id, title: id, actions: [] });
    expect(sectionsOf([group("moi"), group("articles")]).map((s) => [s.title, s.groups.map((g) => g.id)])).toEqual([
      ["Nội dung", ["articles"]],
      ["Khác", ["moi"]],
    ]);
  });
});

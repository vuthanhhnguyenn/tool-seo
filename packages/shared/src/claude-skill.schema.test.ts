import { describe, expect, it } from "vitest";
import { ClaudeSkillFileSchema, ClaudeSkillSaveSchema, parseSkillHeader } from "./claude-skill.schema";

const skill = (header: string) => ({ files: [{ path: "SKILL.md", content: `---\n${header}\n---\n\n# Nội dung` }] });

describe("parseSkillHeader", () => {
  it("reads plain, quoted and folded values", () => {
    expect(parseSkillHeader("---\nname: a-b\ndescription: Một dòng: có hai chấm\n---\nx")).toEqual({ name: "a-b", description: "Một dòng: có hai chấm" });
    expect(parseSkillHeader('---\nname: "a"\ndescription: "Có nháy"\n---\n')).toEqual({ name: "a", description: "Có nháy" });
    expect(parseSkillHeader("---\r\nname: a\r\ndescription: >\r\n  Dòng một\r\n  dòng hai\r\nlicense: x\r\n---\r\n")).toEqual({ name: "a", description: "Dòng một dòng hai" });
    expect(parseSkillHeader("# Không có phần đầu")).toBeNull();
  });
});

describe("ClaudeSkillSaveSchema", () => {
  it("accepts a valid skill and refuses broken ones", () => {
    expect(ClaudeSkillSaveSchema.safeParse(skill("name: viet-bai\ndescription: Dùng khi viết bài")).success).toBe(true);
    expect(ClaudeSkillSaveSchema.safeParse(skill("name: Viết Bài\ndescription: x")).success).toBe(false);
    expect(ClaudeSkillSaveSchema.safeParse(skill("name: a")).success).toBe(false);
    expect(ClaudeSkillSaveSchema.safeParse(skill("name: a\ndescription: có <thẻ>")).success).toBe(false);
    expect(ClaudeSkillSaveSchema.safeParse({ files: [{ path: "references/a.md", content: "x" }] }).success).toBe(false);
  });

  it("keeps file paths inside the skill", () => {
    for (const path of ["../a.md", "references/../../a.md", "/etc/a.md", "references/.env", "scripts/a.sh"])
      expect(ClaudeSkillFileSchema.safeParse({ path, content: "" }).success).toBe(false);
  });
});

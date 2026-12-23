import { z } from "zod";

/** Skills use the open SKILL.md layout, so the same folder works in the hupuna-skill repo and in Claude Code. */
export const SKILL_FILE = "SKILL.md";
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PATH = /^(SKILL\.md|(references|examples|assets|evals)\/[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.(md|txt|json|csv))$/;

export const ClaudeSkillNameSchema = z.string().max(64).regex(NAME, "Tên skill chỉ gồm chữ thường không dấu, số và dấu gạch ngang");

export const ClaudeSkillFileSchema = z.object({
  path: z.string().regex(PATH, "Tài liệu phải nằm trong references, examples, assets hoặc evals và có đuôi .md, .txt, .json hay .csv"),
  content: z.string().max(60_000, "Mỗi tài liệu tối đa 60.000 ký tự"),
});
export type ClaudeSkillFile = z.infer<typeof ClaudeSkillFileSchema>;

export const ClaudeSkillSchema = z.object({
  name: z.string(),
  description: z.string(),
  enabled: z.boolean(),
  /** Ships with the tool, so it can go back to its original text and cannot be deleted. */
  builtin: z.boolean(),
  /** A built-in skill whose text was changed here. */
  edited: z.boolean(),
  updatedAt: z.string().nullable(),
  files: z.array(ClaudeSkillFileSchema),
});
export type ClaudeSkill = z.infer<typeof ClaudeSkillSchema>;

/** Name and description from the header of a SKILL.md. Reads plain, quoted and folded (`>`, `|`) values. */
export function parseSkillHeader(markdown: string): { name: string; description: string } | null {
  const header = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(markdown)?.[1];
  if (!header) return null;
  const lines = header.split(/\r?\n/);
  const field = (key: string): string => {
    const at = lines.findIndex((line) => line.startsWith(`${key}:`));
    if (at === -1) return "";
    const first = lines[at].slice(key.length + 1).trim();
    const more: string[] = [];
    for (const line of lines.slice(at + 1)) {
      if (line.trim() !== "" && !/^\s/.test(line)) break;
      more.push(line.trim());
    }
    const value = [/^[>|][+-]?$/.test(first) ? "" : first, ...more].join(" ").replace(/\s+/g, " ").trim();
    return value.replace(/^(["'])([\s\S]*)\1$/, "$2");
  };
  return { name: field("name"), description: field("description") };
}

/** The same limits the skill-creator validator of the hupuna-skill repo checks. */
export const ClaudeSkillSaveSchema = z
  .object({ files: z.array(ClaudeSkillFileSchema).min(1).max(30), enabled: z.boolean().default(true) })
  .superRefine(({ files }, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", path: ["files"], message });
    if (new Set(files.map((f) => f.path)).size !== files.length) fail("Có hai tài liệu trùng tên");
    const main = files.find((f) => f.path === SKILL_FILE);
    if (!main) return fail("Skill phải có file SKILL.md");
    const header = parseSkillHeader(main.content);
    if (!header) return fail("SKILL.md phải mở đầu bằng phần --- có name và description");
    if (!ClaudeSkillNameSchema.safeParse(header.name).success) fail("name trong SKILL.md chỉ gồm chữ thường không dấu, số và dấu gạch ngang");
    if (!header.description) fail("SKILL.md thiếu description, Claude dựa vào đó để biết khi nào dùng skill");
    if (header.description.length > 1024) fail("description tối đa 1.024 ký tự");
    if (/[<>]/.test(header.description)) fail("description không được có dấu < hoặc >");
  });
export type ClaudeSkillSave = z.input<typeof ClaudeSkillSaveSchema>;

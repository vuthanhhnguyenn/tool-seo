import type { ClaudeAction, ClaudeActionGroup, ClaudeRisk } from "@seo/shared";

export type Level = { label: string; risks: ClaudeRisk[] };
const LEVELS: Level[] = [
  { label: "Tắt", risks: [] },
  { label: "Chỉ xem", risks: ["read"] },
  { label: "Xem và sửa", risks: ["read", "write"] },
  { label: "Tất cả", risks: ["read", "write", "paid", "danger"] },
];

/** The levels that make a difference for these functions: without anything to edit, "Xem và sửa" is left out. */
export function levelsOf(actions: ClaudeAction[]): Level[] {
  const count = (level: Level) => actions.filter((a) => level.risks.includes(a.risk)).length;
  const levels = LEVELS.filter((level, i) => i === 0 || count(level) > count(LEVELS[i - 1]));
  return levels.length === 2 ? [levels[0], { ...levels[1], label: "Bật" }] : levels;
}

/** Undefined when single functions were chosen by hand. */
export const currentLevel = (actions: ClaudeAction[]) =>
  levelsOf(actions).find((level) => actions.every((a) => a.granted === level.risks.includes(a.risk)));

const SECTIONS: { title: string; groups: string[] }[] = [
  { title: "Nghiên cứu", groups: ["research", "competitors", "pipelines"] },
  { title: "Nội dung", groups: ["articles", "images", "batches"] },
  { title: "Dữ liệu và hướng dẫn cho AI", groups: ["catalog", "knowledge", "rules", "skills"] },
];

/** The groups in the order of the work; a group added later still shows, under "Khác". */
export function sectionsOf(groups: ClaudeActionGroup[]) {
  const placed = new Set(SECTIONS.flatMap((s) => s.groups));
  return [
    ...SECTIONS.map((s) => ({ title: s.title, groups: s.groups.flatMap((id) => groups.filter((g) => g.id === id)) })),
    { title: "Khác", groups: groups.filter((g) => !placed.has(g.id)) },
  ].filter((s) => s.groups.length > 0);
}

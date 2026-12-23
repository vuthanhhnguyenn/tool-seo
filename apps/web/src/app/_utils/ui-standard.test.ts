import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** Keeps every page on the shared look. The rules and what to use instead: docs/design/README.md */
const APP = fileURLToPath(new URL("..", import.meta.url));
const files = readdirSync(APP, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx") && !f.includes(".test."));

const PALETTE = "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const RULES: { name: string; found: RegExp; use: string }[] = [
  { name: "màu thô của Tailwind", found: new RegExp(`(?:bg|text|border|ring|divide|from|to|via|fill|stroke)-(?:${PALETTE})(?:-\\d+)?\\b`, "g"), use: "surface, raised, line, text, muted, accent, ok, warn, danger" },
  { name: "mã màu viết thẳng", found: /["'[]#[0-9a-fA-F]{6}\b/g, use: "tên màu trong globals.css" },
  { name: "chuyển sắc", found: /bg-(?:gradient|linear|radial)-[\w-]+/g, use: "nền phẳng surface hoặc raised" },
  { name: "chữ nhỏ hơn 12px", found: /text-\[(?:[0-9]|1[01])(?:\.\d+)?px\]/g, use: "text-xs" },
  { name: "chữ quá đậm", found: /\bfont-(?:bold|extrabold|black)\b/g, use: "font-semibold" },
];

function offences(found: RegExp) {
  return files.flatMap((file) =>
    readFileSync(join(APP, file), "utf8")
      .split("\n")
      .flatMap((line, i) => (line.match(found) ?? []).map((hit) => `${relative(APP, join(APP, file))}:${i + 1} ${hit}`)),
  );
}

describe("chuẩn giao diện", () => {
  it.each(RULES)("không dùng $name, thay bằng $use", ({ found }) => {
    expect(offences(found)).toEqual([]);
  });

  it("mọi trang rộng hết màn hình", () => {
    // The sign-in, set-up and lock screens are a single small form in the middle of the page.
    const centred = /(?:login\/page|lock-screen|setup)\.tsx$/;
    const narrow = files.filter((file) => !centred.test(file) && /<main[^>]*max-w-/.test(readFileSync(join(APP, file), "utf8")));
    expect(narrow).toEqual([]);
  });
});

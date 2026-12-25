import { expect, it } from "vitest";
import { suggestSpelling } from "./spelling";

const zalo = ["Phần mềm quản lý Zalo và phần mềm gộp tin nhắn", "Top 10 phần mềm quản lý nhiều Zalo", "Phần mềm gộp Zalo, Facebook"];

it("puts a mistyped word right and keeps the capitals", () => {
  expect(suggestSpelling("Phần mền gộp zalo", zalo)).toBe("Phần mềm gộp zalo");
});

it("puts back missing accents", () => {
  expect(suggestSpelling("phan mem gộp zalo", zalo)).toBe("phần mềm gộp zalo");
});

it("leaves a keyword the pages write, one they say little about, and sizes", () => {
  expect(suggestSpelling("phần mềm gộp zalo", zalo)).toBeNull();
  expect(suggestSpelling("phần mền gộp zalo", ["phần mềm", "phần mền gộp", "phần mềm, phần mềm, phần mềm"])).toBeNull();
  expect(suggestSpelling("phần mền gộp zalo", ["phần mềm"])).toBeNull();
  const boxes = ["thùng carton 3 lớp, thùng carton 3 lớp", "thùng carton 3 lớp, thùng carton 3 lớp"];
  expect(suggestSpelling("thùng carton 5 lớp", boxes)).toBeNull();
  expect(suggestSpelling("hộp gỗ thông", ["hộp gỗ, hộp giấy, hộp giấy", "hộp giấy, hộp giấy"])).toBeNull();
});

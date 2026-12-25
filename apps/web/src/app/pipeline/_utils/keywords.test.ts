import { expect, it } from "vitest";
import { looksLikeKeyword } from "./keywords";

it("keeps what people search for and drops headings copied from competitors", () => {
  for (const keyword of ["phần mềm quản lý zalo", "các phần mềm giống zalo", "thùng carton 5 lớp"]) expect(looksLikeKeyword(keyword)).toBe(true);
  for (const heading of [
    "Cách 2: Dùng Zalo OA (Official Account)", "Lưu ý quan trọng: Zalo OA và Zalo cá nhân khác nhau", "IV. Bảng so sánh các phần mềm",
    "Tại sao nên dùng phần mềm quản lý nhiều Zalo trên máy tính", "Phần này nối thẳng với nền tảng",
  ]) expect(looksLikeKeyword(heading)).toBe(false);
});

import { expect, it } from "vitest";
import type { CompetitorReading } from "@seo/shared";
import { looksLikeKeyword, onTopic } from "./keywords";

it("keeps what people search for and drops headings copied from competitors", () => {
  for (const keyword of ["phần mềm quản lý zalo", "các phần mềm giống zalo", "thùng carton 5 lớp"]) expect(looksLikeKeyword(keyword)).toBe(true);
  for (const heading of [
    "Cách 2: Dùng Zalo OA (Official Account)", "Lưu ý quan trọng: Zalo OA và Zalo cá nhân khác nhau", "IV. Bảng so sánh các phần mềm",
    "Tại sao nên dùng phần mềm quản lý nhiều Zalo trên máy tính", "Phần này nối thẳng với nền tảng",
  ]) expect(looksLikeKeyword(heading)).toBe(false);
});

it("drops Google suggestions about something else that shares a word with the keyword", () => {
  const reading = { sources: [{ title: "Mã FEFCO là gì", points: ["Bảng mã thùng carton 0201", "FEFCO ESBO code"], questions: [] }] } as unknown as CompetitorReading;
  for (const keyword of ["fefco esbo code", "mã thùng carton", "tra cứu mã fefco"]) expect(onTopic(keyword, "mã FEFCO", reading)).toBe(true);
  for (const keyword of ["ăn mã là ăn gì", "mã cổ phiếu fecon", "đọc mã 2fa", "mã fcode"]) expect(onTopic(keyword, "mã FEFCO", reading)).toBe(false);
  expect(onTopic("mã fcode", "mã FEFCO", null)).toBe(true);
});

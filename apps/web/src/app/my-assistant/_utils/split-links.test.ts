import { expect, it } from "vitest";
import { splitLinks } from "./split-links";

const links = (text: string) => splitLinks(text).flatMap(({ href }) => href ?? []);

it("opens addresses and pages of the tool typed as plain words", () => {
  expect(splitLinks("Xem https://a.vn/x?y=1. Hết")).toEqual([{ text: "Xem " }, { text: "https://a.vn/x?y=1", href: "https://a.vn/x?y=1" }, { text: ". Hết" }]);
  expect(links("Bài ở /writing/121, quyền ở /my-assistant?muc=quyen (và /data)")).toEqual(["/writing/121", "/my-assistant?muc=quyen", "/data"]);
  expect(links("https://vi.wikipedia.org/wiki/PE_(nhựa)")).toEqual(["https://vi.wikipedia.org/wiki/PE_(nhựa)"]);
});

it("leaves other words alone", () => {
  for (const text of ["Giá 5.000đ/kg", "và/hoặc", "từ khóa/data", "/database", "/etc/passwd", ""]) expect(links(text)).toEqual([]);
});

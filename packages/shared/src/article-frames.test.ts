import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ARTICLE_FRAMES, detectFrame, frameFor } from "./article-frames";

it("is the list the Writer uses", () => {
  const file = new URL("../../../apps/writer/writer/article-frames.json", import.meta.url);
  expect(ARTICLE_FRAMES).toEqual(JSON.parse(readFileSync(file, "utf8")));
});

it("finds the frame of a keyword the way the Writer does", () => {
  for (const frame of ARTICLE_FRAMES) expect(detectFrame(frame.example, frame.pageType).id).toBe(frame.id);
  expect(detectFrame("so sánh các loại băng dính", "blog").id).toBe("so_sanh");
  expect(detectFrame("in mã vạch lên thùng", "blog").id).toBe("kien_thuc");
  expect(detectFrame("hộp carton giá rẻ", "product").id).toBe("danh_muc");
});

it("keeps the chosen frame only for its own page type", () => {
  expect(frameFor("màng pe", "blog", "so_sanh").id).toBe("so_sanh");
  expect(frameFor("màng pe", "product", "so_sanh").id).toBe("danh_muc");
  expect(frameFor("màng pe", "blog", "tin-tuc").id).toBe("kien_thuc");
});

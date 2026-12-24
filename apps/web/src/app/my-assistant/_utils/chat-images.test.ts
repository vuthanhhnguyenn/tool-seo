import { expect, it } from "vitest";
import { imageData, pastedImages } from "./chat-images";

const clipboard = (text: string, ...types: string[]) => ({
  getData: () => text,
  files: types.map((type) => new File(["x"], "a", { type })) as unknown as FileList,
});

it("takes a pasted screenshot, not the picture Excel adds to copied cells", () => {
  expect(pastedImages(clipboard("", "image/png", "application/pdf")).map((f) => f.type)).toEqual(["image/png"]);
  expect(pastedImages(clipboard("màng PE\t900", "image/png"))).toEqual([]);
  expect(pastedImages(null)).toEqual([]);
});

it("sends only the base64 part", () => {
  expect(imageData([{ id: "1", url: "data:image/png;base64,iVBORw0KGgo=" }])).toEqual(["iVBORw0KGgo="]);
});

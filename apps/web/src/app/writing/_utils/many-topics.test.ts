import { expect, it } from "vitest";
import { readTopics } from "./many-topics";

it("reads one keyword per line, each once", () => {
  expect(readTopics(" thùng  carton \n\nMàng PE\nThùng carton\n")).toEqual(["thùng carton", "Màng PE"]);
});

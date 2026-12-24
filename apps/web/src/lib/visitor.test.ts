import { expect, it } from "vitest";
import { deviceName } from "./visitor";

it("names the device and the browser", () => {
  expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1")).toBe("iPhone · Safari");
  expect(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0")).toBe("Máy Windows · Edge");
  expect(deviceName("")).toBe("Máy tính");
});

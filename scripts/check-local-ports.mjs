import { existsSync, readFileSync } from "node:fs";
import { createConnection } from "node:net";
import { parseEnv } from "node:util";

const file = new URL("../apps/api/.env", import.meta.url);
const api = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
const services = [
  ["Web", Number(process.env.PORT || 3000)],
  ["API", Number(process.env.PORT || api.PORT || 4000)],
  ["Writer", 4100],
];

function listening(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: "localhost", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

const busy = [];
for (const [name, port] of services) {
  if (await listening(port)) busy.push(`${name} (cổng ${port})`);
}
if (busy.length) {
  console.error(`Cổng đang được dùng: ${busy.join(", ")}. Đã bỏ qua lần khởi động mới.`);
  console.error("Nếu dự án đang chạy, hãy dùng phiên hiện tại. Để khởi động lại, nhấn Ctrl+C ở terminal cũ trước.");
  process.exitCode = 1;
}

import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../apps/writer/", import.meta.url));
const python = join(cwd, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const args = ["--factory", "writer.main:create_app", "--host", "127.0.0.1", "--port", "4100"];
const hasVenv = existsSync(python);
// A pull can add Python packages: bring an existing environment up to date before starting.
if (hasVenv && spawnSync("uv", ["sync", "--frozen"], { cwd, stdio: "inherit" }).status !== 0) {
  console.warn("Không đồng bộ được gói Python của Writer, chạy với môi trường hiện có. Nếu thiếu gói, chạy `uv sync` trong apps/writer.");
}
const writer = spawn(
  hasVenv ? python : "uv",
  hasVenv ? ["-m", "uvicorn", ...args] : ["run", "uvicorn", ...args],
  { cwd, stdio: "inherit" },
);

writer.on("error", (error) => {
  console.error(`Không chạy được Writer. Kiểm tra Python hoặc uv (xem docs/setup.md). ${error.message}`);
  process.exitCode = 1;
});
writer.on("exit", (code) => { process.exitCode = code ?? 1; });
process.on("SIGINT", () => writer.kill());
process.on("SIGTERM", () => writer.kill());

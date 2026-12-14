// Runs a Cloudflare quick tunnel to the local API, then points Vercel at its new URL.
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const URL_PATTERN = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/;
const URL_TIMEOUT_MS = 30000;
const apiUrl = "http://127.0.0.1:4000";

if (process.argv.includes("--wait-for-api")) {
  if (spawnSync("cloudflared", ["--version"], { stdio: "ignore" }).status !== 0) {
    console.error("Không chạy được cloudflared. Kiểm tra cài đặt và PATH (xem docs/setup.md).");
    process.exit(1);
  }
  const deadline = Date.now() + 90000;
  console.log(`Đang chờ API ở ${apiUrl} trước khi deploy.`);
  while (true) {
    const response = await fetch(`${apiUrl}/health`, {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    // The Nest API guard can return 401 before the health handler runs.
    if (response?.ok || response?.status === 401) break;
    if (Date.now() >= deadline) {
      console.error("API chưa sẵn sàng sau 90 giây. Kiểm tra log [api] rồi chạy lại.");
      process.exit(1);
    }
    await delay(1000);
  }
}

const tunnel = spawn("cloudflared", ["tunnel", "--url", apiUrl], {
  stdio: ["ignore", "pipe", "pipe"],
});

tunnel.on("error", (error) => {
  console.error(`Không chạy được cloudflared (đã cài chưa? xem docs/setup.md): ${error.message}`);
  process.exit(1);
});
tunnel.on("exit", (code) => process.exit(process.exitCode || (code ?? 0)));
process.on("SIGINT", () => tunnel.kill());
process.on("SIGTERM", () => tunnel.kill());

const url = await new Promise((resolve) => {
  const timer = setTimeout(() => resolve(null), URL_TIMEOUT_MS);
  let seen = "";
  let found = false;
  const read = (chunk) => {
    process.stdout.write(chunk);
    if (found) return;
    seen += chunk;
    const match = seen.match(URL_PATTERN);
    if (match) {
      found = true;
      clearTimeout(timer);
      resolve(match[0]);
    }
  };
  tunnel.stdout.on("data", read);
  tunnel.stderr.on("data", read);
});

if (!url) {
  console.error("Quá 30 giây không thấy URL trycloudflare.com. Kiểm tra mạng rồi chạy lại.");
  tunnel.kill();
  process.exit(1);
}

// shell: true so that vercel.cmd resolves on Windows. All commands are constants.
function vercel(command, { input, capture } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(`vercel ${command}`, {
      shell: true,
      stdio: ["pipe", capture ? "pipe" : "inherit", "inherit"],
    });
    let output = "";
    child.stdout?.on("data", (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    child.stdin.end(input);
    child.on("close", (code) =>
      code === 0 ? resolve(output.trim()) : reject(new Error(`vercel ${command} (exit ${code})`)),
    );
  });
}

try {
  // Update in place: newer Vercel CLIs refuse to remove a variable without a person approving.
  await vercel("env update BE_URL production --yes", { input: url }).catch(() =>
    vercel("env add BE_URL production", { input: url }),
  );
  const deployed = await vercel("--prod --yes", { capture: true });
  console.log(`\nXong: ${deployed.split(/\s+/).pop()}\nTunnel: ${url}\nGiữ cửa sổ này mở. Ctrl+C để tắt.`);
} catch (error) {
  console.error(`\nLỗi ở bước: ${error.message}.`);
  process.exitCode = 1;
  tunnel.kill();
}

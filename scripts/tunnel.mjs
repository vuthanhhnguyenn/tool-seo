// Runs a Cloudflare quick tunnel to the local API, then points Vercel at its new URL.
import { spawn } from "node:child_process";

const URL_PATTERN = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/;
const URL_TIMEOUT_MS = 30000;

const tunnel = spawn("cloudflared", ["tunnel", "--url", "http://localhost:4000"], {
  stdio: ["ignore", "pipe", "pipe"],
});

tunnel.on("error", (error) => {
  console.error(`Không chạy được cloudflared (đã cài chưa? xem docs/setup.md): ${error.message}`);
  process.exit(1);
});
tunnel.on("exit", (code) => process.exit(code ?? 0));
process.on("SIGINT", () => tunnel.kill());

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
  console.error(`\nLỗi ở bước: ${error.message}. Tunnel vẫn đang chạy tại ${url}.`);
}

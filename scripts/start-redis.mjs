import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const args = ["compose", "up", "-d", "redis"];
const options = { stdio: "inherit" };
let result = spawnSync("docker", args, options);

if (result.error?.code === "ENOENT" && process.platform === "win32") {
  // Docker Desktop can be installed for just the current Windows user.
  const docker = [
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs", "DockerDesktop"),
    process.env.ProgramFiles && join(process.env.ProgramFiles, "Docker", "Docker"),
  ].filter(Boolean).map((dir) => join(dir, "resources", "bin", "docker.exe")).find(existsSync);
  if (docker) result = spawnSync(docker, args, options);
}

if (result.error) console.error(`Không tìm được Docker CLI: ${result.error.message}`);
process.exitCode = result.status ?? 1;

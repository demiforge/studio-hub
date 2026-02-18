import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { isServiceRunning } from "./serviceStatus.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.join(__dirname, "..", "index.js");

const POLL_INTERVAL_MS = 300;
const MAX_WAIT_MS = 10_000;

/**
 * 确保 Hub 服务正在运行。
 * 如果未运行，以 detached 后台进程启动 Hub，并等待就绪。
 *
 * @returns true = Hub 已在运行，false = 本次启动了新 Hub
 * @throws Hub 启动超时
 */
export async function ensureHubRunning(port: number): Promise<boolean> {
  if (await isServiceRunning(port)) {
    return true;
  }

  // 以 detached 子进程启动 Hub serve，MCP 退出后 Hub 继续运行
  const child = spawn(process.execPath, [CLI_PATH, "serve"], {
    env: { ...process.env, STUDIO_HUB_PORT: String(port) },
    cwd: process.cwd(), // 保留 CWD 以检测 .local-hub/
    detached: true,
    stdio: "ignore",
  });
  child.unref();

  // 轮询等待 Hub 就绪
  const start = Date.now();
  while (Date.now() - start < MAX_WAIT_MS) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    if (await isServiceRunning(port)) {
      return false;
    }
  }

  throw new Error(`Hub 服务启动超时 (${MAX_WAIT_MS / 1000}秒)`);
}

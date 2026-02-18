/**
 * E2E 共享 setup — 提供 Hub server + Studio 生命周期管理。
 *
 * 用法:
 *   const env = await setupE2E();
 *   // ... 测试 ...
 *   await teardownE2E(env);
 */
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import http from "http";
import { fileURLToPath } from "url";
import { StudioManager } from "../hub/StudioManager.js";
import { createApp, type AppState } from "../server/httpServer.js";
import { createWsServer } from "../server/wsServer.js";
import { injectRuntime } from "../utils/injectRuntime.js";
import type express from "express";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MONOREPO_ROOT = path.resolve(__dirname, "../../../..");
const PLUGINS_DIR = path.join(MONOREPO_ROOT, "packages", "plugins");
const FIXTURE_PLACE = path.join(MONOREPO_ROOT, "tests", "game.rbxl");
const STATIC_DIR = path.join(MONOREPO_ROOT, "packages", "hub", "public");

export const shouldRunE2E = process.env.RUN_E2E === "1";

export interface E2EEnv {
  readonly tmpDir: string;
  readonly placePath: string;
  readonly realPlacePath: string;
  readonly server: http.Server;
  readonly studioManager: StudioManager;
  readonly app: express.Express;
  readonly state: AppState;
  readonly port: number;
}

/** rspo CLI 包装 */
export function rspo(...args: string[]): unknown {
  const result = execFileSync("npx", ["rspo", ...args], {
    encoding: "utf-8",
    timeout: 90_000,
  });
  return JSON.parse(result.trim());
}

/** 等待条件成立，超时抛出 */
export async function waitFor(
  fn: () => boolean | Promise<boolean>,
  { timeout = 30_000, interval = 1000, label = "condition" } = {},
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

/** 获取第一个 Studio ID */
export function getStudioId(studioManager: StudioManager): string {
  const studios = studioManager.getAll();
  if (studios.length === 0) throw new Error("No studio connected");
  return studios[0].id;
}

export interface SetupE2EOptions {
  /** Additional plugin directories to inject (merged with default PLUGINS_DIR) */
  readonly extraPluginDirs?: ReadonlyArray<string>;
}

/**
 * 启动完整 E2E 环境：
 * 1. 创建临时目录，复制 place 文件
 * 2. 启动 Hub server（含 staticDir + onUIEvent）
 * 3. 注入 Runtime（带端口 + 插件）
 * 4. 打开 Studio
 * 5. 等待 WS 连接
 */
export async function setupE2E(options?: SetupE2EOptions): Promise<E2EEnv> {
  // 1. 临时目录
  const tmpDir = fs.mkdtempSync(
    path.join(fs.realpathSync(os.tmpdir()), "hub-e2e-"),
  );
  const placePath = path.join(tmpDir, "game.rbxl");
  fs.copyFileSync(FIXTURE_PLACE, placePath);
  const realPlacePath = fs.realpathSync(placePath);

  // 2. Hub server（含 staticDir 以支持 Web UI 测试）
  const studioManager = new StudioManager();
  const { app, state } = createApp({
    studioManager,
    staticDir: STATIC_DIR,
  });

  const server = http.createServer(app);
  createWsServer({
    httpServer: server,
    studioManager,
    pendingResults: state.pendingResults,
    subscriptionManager: state.subscriptionManager,
    onUIEvent: state.addUIEvent,
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  // 3. 注入 Runtime
  const pluginDirs = [PLUGINS_DIR, ...(options?.extraPluginDirs ?? [])];
  await injectRuntime(placePath, {
    extraPluginDirs: pluginDirs,
    port,
  });

  // 4. 打开 Studio
  rspo("open", realPlacePath);

  // 5. 等待 WS 连接
  await waitFor(() => studioManager.getAll().length > 0, {
    timeout: 60_000,
    label: "Studio WS connection",
  });

  return {
    tmpDir,
    placePath,
    realPlacePath,
    server,
    studioManager,
    app,
    state,
    port,
  };
}

/**
 * 清理 E2E 环境：关闭 Studio + server + 删除临时目录
 */
export async function teardownE2E(env: E2EEnv): Promise<void> {
  try {
    rspo("close", env.realPlacePath);
  } catch {
    // ignore
  }

  await new Promise<void>((resolve) => env.server.close(() => resolve()));

  fs.rmSync(env.tmpDir, { recursive: true, force: true });
}

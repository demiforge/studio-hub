import path from "path";
import fs from "fs";
import http from "http";
import { spawn, type ChildProcess } from "child_process";
import express from "express";
import type { PluginManifest } from "../hub/pluginTypes.js";

/**
 * 挂载后的插件 Web UI 信息
 */
export interface PluginWebInfo {
  readonly name: string;
  readonly mountPath: string;
  readonly webRoot: string;
  readonly toolWebPaths: Readonly<Record<string, string>>;
  readonly devMode: boolean;
}

/**
 * 读取插件的 plugin.json
 */
function readManifest(pluginDir: string): PluginManifest | null {
  const manifestPath = path.join(
    pluginDir,
    ".studio-hub-plugin",
    "plugin.json",
  );
  if (!fs.existsSync(manifestPath)) return null;

  try {
    const raw = fs.readFileSync(manifestPath, "utf-8");
    return JSON.parse(raw) as PluginManifest;
  } catch {
    return null;
  }
}

/**
 * 检测插件是否处于开发模式
 * 条件：web/ 源目录（非 dist）下存在 package.json
 */
function detectDevMode(pluginDir: string, webField: string): boolean {
  const webSourceDir = path.resolve(pluginDir, path.dirname(webField));
  const packageJsonPath = path.join(webSourceDir, "package.json");
  return fs.existsSync(packageJsonPath);
}

/** 活跃的 dev server 子进程 */
const devProcesses: ChildProcess[] = [];

/**
 * 启动插件的 dev server（异步，fire-and-forget）
 * 解析 dev server stdout 中的端口号，或使用指定端口
 */
function spawnDevServer(
  pluginDir: string,
  webField: string,
  onReady: (port: number) => void,
): void {
  const webSourceDir = path.resolve(pluginDir, path.dirname(webField));

  // 使用随机端口（通过 PORT 环境变量传递给 dev server）
  const port = 30000 + Math.floor(Math.random() * 10000);

  const child = spawn("npm", ["run", "dev", "--", "--port", String(port)], {
    cwd: webSourceDir,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PORT: String(port) },
  });

  devProcesses.push(child);

  child.on("exit", () => {
    const idx = devProcesses.indexOf(child);
    if (idx >= 0) devProcesses.splice(idx, 1);
  });

  child.stderr?.on("data", (data: Buffer) => {
    console.error(`[PluginWeb:dev] ${data.toString().trim()}`);
  });

  // 轮询等待 dev server 就绪
  let attempts = 0;
  const maxAttempts = 30;
  const interval = setInterval(() => {
    attempts++;
    const req = http.request(
      { hostname: "127.0.0.1", port, path: "/", method: "HEAD", timeout: 1000 },
      () => {
        clearInterval(interval);
        onReady(port);
      },
    );
    req.on("error", () => {
      if (attempts >= maxAttempts) {
        clearInterval(interval);
        console.warn(
          `[PluginWeb] Dev server failed to start within ${maxAttempts * 500}ms`,
        );
      }
    });
    req.end();
  }, 500);
}

/**
 * 创建反代中间件：将请求转发到 dev server
 * 在 dev server 就绪前返回 503
 */
function createProxyMiddleware(
  pluginName: string,
): { middleware: express.RequestHandler; setPort: (port: number) => void } {
  let devPort: number | null = null;

  const setPort = (port: number) => {
    devPort = port;
  };

  const middleware: express.RequestHandler = (req, res) => {
    if (devPort === null) {
      res.status(503).json({
        error: `Dev server for ${pluginName} is starting...`,
      });
      return;
    }

    const proxyReq = http.request(
      {
        hostname: "127.0.0.1",
        port: devPort,
        path: req.url,
        method: req.method,
        headers: req.headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
      },
    );

    proxyReq.on("error", () => {
      res.status(502).json({ error: "Dev server unreachable" });
    });

    req.pipe(proxyReq, { end: true });
  };

  return { middleware, setPort };
}

/**
 * 清理所有 dev server 子进程（进程退出时调用）
 */
export function cleanupDevServers(): void {
  for (const child of devProcesses) {
    child.kill();
  }
  devProcesses.length = 0;
}

/**
 * 扫描 pluginsDir 中有 web 字段的插件，挂载静态服务到 /plugins/<name>/
 * 如果插件 web/ 源目录含 package.json，启动 dev server 并反代
 * 返回挂载信息（用于 Hub Web UI 动态渲染 iframe）
 */
export function mountPluginWebRoutes(
  app: express.Express,
  pluginsDir: string,
): ReadonlyArray<PluginWebInfo> {
  if (!fs.existsSync(pluginsDir)) return [];

  const results: PluginWebInfo[] = [];
  const entries = fs.readdirSync(pluginsDir, { withFileTypes: true });

  for (const entry of entries) {
    const pluginDir = path.join(pluginsDir, entry.name);
    if (
      !entry.isDirectory() &&
      !(entry.isSymbolicLink() && fs.statSync(pluginDir).isDirectory())
    )
      continue;
    const manifest = readManifest(pluginDir);
    if (!manifest?.web) continue;

    const webRoot = path.resolve(pluginDir, manifest.web);
    const mountPath = `/plugins/${manifest.name}`;
    const isDevMode = detectDevMode(pluginDir, manifest.web);

    if (isDevMode) {
      // Dev mode: 启动 dev server，通过反代转发请求
      const { middleware, setPort } = createProxyMiddleware(manifest.name);
      app.use(mountPath, middleware);

      spawnDevServer(pluginDir, manifest.web, (port) => {
        setPort(port);
        console.log(
          `[PluginWeb] ${manifest.name}: dev server ready → proxy to localhost:${port}`,
        );
      });
    } else {
      // Production mode: serve 静态文件
      if (!fs.existsSync(webRoot)) {
        console.warn(
          `[PluginWeb] web directory not found: ${webRoot} (plugin: ${manifest.name})`,
        );
        continue;
      }
      app.use(mountPath, express.static(webRoot));
    }

    const toolWebPaths: Record<string, string> = {};
    if (manifest.tools) {
      for (const tool of manifest.tools) {
        if (tool.web) {
          toolWebPaths[tool.name] = `${mountPath}${tool.web}`;
        }
      }
    }

    results.push({
      name: manifest.name,
      mountPath,
      webRoot,
      toolWebPaths,
      devMode: isDevMode,
    });
  }

  return results;
}

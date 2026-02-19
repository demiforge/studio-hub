import express, { Request, Response } from "express";
import { createServer } from "http";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { v4 as uuidv4 } from "uuid";
import { studioManager as defaultStudioManager } from "../hub/StudioManager.js";
import type { StudioManager } from "../hub/StudioManager.js";
import {
  isInstalledAsService,
  isServiceRunning,
  isRunningAsService,
} from "../utils/serviceStatus.js";
import type { StudioListResponse, StudioInstance } from "../types.js";
import {
  resolveFileParams,
  findToolDescriptor,
} from "../utils/fileResolver.js";
import {
  discoverPluginManifestsMultiLevel,
  findProjectPluginsDir,
} from "../hub/pluginDiscovery.js";
import { getPluginsDir } from "../hub/hubPaths.js";
import type { PluginToolDef } from "../hub/pluginTypes.js";
import { SubscriptionManager } from "../hub/subscriptionManager.js";
import { createWsServer } from "./wsServer.js";
import {
  serializeDownstreamMessage,
  isMethodAllowedForState,
} from "./wsProtocol.js";
import {
  isHubMethod,
  getHubMethodContext,
  executeHubMethod,
  buildHubMethodMap,
  type HubMethodInfo,
} from "../hub/hubMethods.js";
import {
  mountPluginWebRoutes,
  registerDevServerCleanup,
} from "./pluginWebServer.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 从 package.json 读取版本号
const packageJsonPath = path.join(__dirname, "..", "..", "package.json");
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf-8"));
const VERSION = packageJson.version;

// 等待结果的请求（requestId -> resolver）
interface PendingResult {
  resolve: (result: unknown) => void;
  timer: NodeJS.Timeout;
  runtimeLogs: Array<{ timestamp: number; level: string; message: string }>;
  target: string;
}

// UI 事件
interface UIEvent {
  type: string;
  data: unknown;
  timestamp: number;
}

export interface AppOptions {
  studioManager: StudioManager;
  pluginTools?: ReadonlyArray<PluginToolDef>;
  hubMethodMap?: ReadonlyMap<string, HubMethodInfo>;
  staticDir?: string;
  pluginsDirs?: readonly string[];
  subscriptionManager?: SubscriptionManager;
}

export interface AppState {
  pendingResults: Map<string, PendingResult>;
  subscriptionManager: SubscriptionManager;
  addUIEvent: (type: string, data: unknown) => void;
}

/** 路由注册共享上下文 */
interface RouteContext {
  readonly app: express.Express;
  readonly studioManager: StudioManager;
  readonly pluginTools: ReadonlyArray<PluginToolDef>;
  readonly hubMethodMap: ReadonlyMap<string, HubMethodInfo>;
  readonly subscriptionManager: SubscriptionManager;
  readonly pendingResults: Map<string, PendingResult>;
  readonly toolWebPaths: Readonly<Record<string, string>>;
  resolveStudio(id: string): StudioInstance | undefined;
  callStudio(
    studioId: string,
    method: string,
    params: unknown,
    timeout?: number,
    target?: "server" | "client",
  ): Promise<CallResult>;
  addUIEvent(type: string, data: unknown): void;
}

interface CallResult {
  success: boolean;
  result?: unknown;
  logs?: unknown;
  error?: string;
}

// ==================== Route groups ====================

function registerStudioRoutes(ctx: RouteContext): void {
  const { app, studioManager } = ctx;

  app.get("/api/studios", (_req: Request, res: Response) => {
    const studios = studioManager.getAll();
    const response: StudioListResponse = {
      studios: studios.map((s) => ({
        id: s.id,
        type: s.type,
        placeId: s.placeId || undefined,
        placeName: s.placeName,
        connectedAt: s.connectedAt.toISOString(),
        clientCount: studioManager.getWs(s.id)?.readyState === 1 ? 1 : 0,
      })),
    };
    res.json(response);
  });

  app.get("/api/studios/:id", (req: Request, res: Response) => {
    const studio = ctx.resolveStudio(req.params.id);
    if (!studio) {
      res.status(404).json({ success: false, error: "Studio not found" });
      return;
    }
    res.json({
      id: studio.id,
      type: studio.type,
      placeId: studio.placeId || undefined,
      placeName: studio.placeName,
      gameState: studio.gameState,
      connectedAt: studio.connectedAt.toISOString(),
      clientCount: studioManager.getWs(studio.id)?.readyState === 1 ? 1 : 0,
    });
  });

  app.get("/api/studios/:id/methods", (req: Request, res: Response) => {
    const studio = ctx.resolveStudio(req.params.id);
    if (!studio) {
      res.status(404).json({ success: false, error: "Studio not found" });
      return;
    }
    res.json({
      methods: studio.methods.map((m) => ({
        ...m,
        context: m.context ?? "both",
      })),
    });
  });

  app.get("/api/studios/:id/logs", (req: Request, res: Response) => {
    const studio = ctx.resolveStudio(req.params.id);
    if (!studio) {
      res.status(404).json({ success: false, error: "Studio not found" });
      return;
    }
    const rawLimit = parseInt(req.query.limit as string, 10);
    const limit = Math.min(
      Math.max(Number.isNaN(rawLimit) ? 100 : rawLimit, 1),
      1000,
    );
    const logs = studioManager.getLogs(studio.id, limit);
    res.json({ logs });
  });
}

function registerCallRoute(ctx: RouteContext): void {
  const { app, studioManager, pluginTools } = ctx;

  app.post("/api/studios/:id/call", async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== "object") {
      res
        .status(400)
        .json({ success: false, error: "Request body is required" });
      return;
    }

    const {
      method,
      params,
      target,
      timeout = 30,
    } = body as {
      method: string;
      params: unknown;
      target?: string;
      timeout?: number;
    };

    if (!method) {
      res.status(400).json({ success: false, error: "method is required" });
      return;
    }

    if (
      timeout !== undefined &&
      (typeof timeout !== "number" || timeout <= 0 || !Number.isFinite(timeout))
    ) {
      res.status(400).json({
        success: false,
        error: "timeout must be a positive number",
      });
      return;
    }

    const studio = ctx.resolveStudio(req.params.id);
    if (!studio) {
      res.status(404).json({ success: false, error: "Studio not found" });
      return;
    }

    // Hub-side 方法：不转发到 Studio，由 Hub 直接处理
    if (isHubMethod(method, ctx.hubMethodMap)) {
      await handleHubMethod(ctx, res, studio, method, params);
      return;
    }

    const methodDescriptor = studio.methods.find((m) => m.name === method);
    if (!methodDescriptor) {
      res
        .status(400)
        .json({ success: false, error: `Method not available: ${method}` });
      return;
    }

    // context 校验：method.context 必须匹配 studio.gameState
    if (!isMethodAllowedForState(methodDescriptor, studio.gameState)) {
      res.status(400).json({
        success: false,
        error: `Method "${method}" requires context "${methodDescriptor.context}", but studio is in "${studio.gameState}" state`,
      });
      return;
    }

    // target 校验：play 模式下，声明了 target 的方法必须提供 target
    const pluginTool = pluginTools.find((t) => t.name === method);
    if (
      studio.gameState === "play" &&
      !target &&
      pluginTool?.target &&
      pluginTool.target.length > 0
    ) {
      res.status(400).json({
        success: false,
        error: `"target" is required when studio is in play mode ("server" or "client")`,
      });
      return;
    }

    // x-file 参数解析：替换 file:// URI 为文件内容
    let resolvedParams = params;
    if (params && typeof params === "object") {
      const tool = findToolDescriptor(pluginTools, method);
      if (tool) {
        try {
          resolvedParams = resolveFileParams(
            params as Record<string, unknown>,
            tool,
          );
        } catch (e) {
          res.status(400).json({
            success: false,
            error: `File parameter resolution failed: ${(e as Error).message}`,
          });
          return;
        }
      }
    }

    try {
      const result = await ctx.callStudio(
        studio.id,
        method,
        resolvedParams,
        timeout,
        target as "server" | "client" | undefined,
      );
      res.json(result);
    } catch (e) {
      res.status(500).json({ success: false, error: (e as Error).message });
    }
  });
}

async function handleHubMethod(
  ctx: RouteContext,
  res: Response,
  studio: StudioInstance,
  method: string,
  params: unknown,
): Promise<void> {
  const requiredContext = getHubMethodContext(method, ctx.hubMethodMap);
  if (requiredContext !== "both" && studio.gameState !== requiredContext) {
    res.status(400).json({
      success: false,
      error: `Method "${method}" requires context "${requiredContext}", but studio is in "${studio.gameState}" state`,
    });
    return;
  }

  try {
    const result = await executeHubMethod(
      method,
      (params ?? {}) as Record<string, unknown>,
      studio,
    );

    // 只有 startGame/stopGame 会改变 gameState
    if (result.success && (method === "startGame" || method === "stopGame")) {
      const newState = method === "startGame" ? "play" : "edit";
      ctx.studioManager.updateGameState(studio.id, newState);
      ctx.addUIEvent("studio_state_changed", {
        studioId: studio.id,
        gameState: newState,
      });
    }

    res.json(result);
  } catch (e) {
    res.status(500).json({ success: false, error: (e as Error).message });
  }
}

function registerNotificationRoutes(ctx: RouteContext): void {
  const { app, subscriptionManager } = ctx;

  app.post("/api/studios/:id/subscribe", (req: Request, res: Response) => {
    const { event, subscriberId } = req.body as {
      event: string;
      subscriberId: string;
    };

    if (!event || !subscriberId) {
      res
        .status(400)
        .json({ success: false, error: "event and subscriberId are required" });
      return;
    }

    const studio = ctx.resolveStudio(req.params.id);
    if (!studio) {
      res.status(404).json({ success: false, error: "Studio not found" });
      return;
    }

    subscriptionManager.subscribe(studio.id, event, subscriberId, () => {
      /* HTTP subscribers poll for notifications */
    });

    res.json({ success: true, event, subscriberId });
  });

  app.post("/api/studios/:id/unsubscribe", (req: Request, res: Response) => {
    const { event, subscriberId } = req.body as {
      event: string;
      subscriberId: string;
    };

    if (!event || !subscriberId) {
      res
        .status(400)
        .json({ success: false, error: "event and subscriberId are required" });
      return;
    }

    const studio = ctx.resolveStudio(req.params.id);
    if (!studio) {
      res.status(404).json({ success: false, error: "Studio not found" });
      return;
    }

    subscriptionManager.unsubscribe(studio.id, event, subscriberId);
    res.json({ success: true, event, subscriberId });
  });
}

function registerUIRoutes(
  ctx: RouteContext,
  uiEvents: UIEvent[],
  waitingUIPolls: Set<Response>,
): void {
  const { app, studioManager, pluginTools, toolWebPaths } = ctx;

  app.get("/api/ui/poll", (req: Request, res: Response) => {
    const since = parseInt(req.query.since as string, 10) || 0;
    const timeout = parseInt(req.query.timeout as string, 10) || 30;

    const newEvents = uiEvents.filter((e) => e.timestamp > since);
    if (newEvents.length > 0) {
      res.json({ events: newEvents });
      return;
    }

    waitingUIPolls.add(res);

    const timer = setTimeout(() => {
      if (waitingUIPolls.has(res)) {
        waitingUIPolls.delete(res);
        try {
          res.json({ events: [] });
        } catch {
          console.warn("[HTTP] UI poll response failed (client disconnected)");
        }
      }
    }, timeout * 1000);

    req.on("close", () => {
      clearTimeout(timer);
      waitingUIPolls.delete(res);
    });
  });

  app.get("/api/ui/init", (_req: Request, res: Response) => {
    const studios = studioManager.getAll();
    res.json({
      studios: studios.map((s) => ({
        id: s.id,
        type: s.type,
        placeName: s.placeName,
        creatorName: s.creatorName,
        creatorType: s.creatorType,
        placeId: s.placeId,
        gameId: s.gameId,
        localPath: s.localPath,
        connectedAt: s.connectedAt.toISOString(),
        gameState: s.gameState,
        methods: s.methods,
        clientCount: studioManager.getWs(s.id)?.readyState === 1 ? 1 : 0,
      })),
      pluginTools,
      toolWebPaths,
    });
  });
}

function registerStatusRoute(app: express.Express): void {
  app.get("/api/status", async (_req: Request, res: Response) => {
    const installed = await isInstalledAsService();
    const serviceRunning = await isServiceRunning();

    res.json({
      version: VERSION,
      uptime: process.uptime(),
      installedAsService: installed,
      serviceRunning,
      runningAsService: isRunningAsService(),
      platform: process.platform,
      nodeVersion: process.version,
    });
  });
}

// ==================== State & helpers ====================

function createRouteContext(
  app: express.Express,
  options: AppOptions,
  pendingResults: Map<string, PendingResult>,
  subscriptionManager: SubscriptionManager,
  toolWebPaths: Readonly<Record<string, string>>,
  addUIEvent: (type: string, data: unknown) => void,
): RouteContext {
  const { studioManager, pluginTools = [], hubMethodMap = new Map() } = options;

  function resolveStudio(id: string): StudioInstance | undefined {
    if (id.startsWith("place:"))
      return studioManager.getByPlaceId(parseInt(id.slice(6), 10));
    if (id.startsWith("local:"))
      return studioManager.getByPlaceName(id.slice(6));
    if (id.startsWith("path:"))
      return studioManager.getByLocalPath(id.slice(5));
    const placeId = parseInt(id, 10);
    if (!isNaN(placeId)) return studioManager.getByPlaceId(placeId);
    return studioManager.getByPlaceName(id);
  }

  function callStudio(
    studioId: string,
    method: string,
    params: unknown,
    timeout = 30,
    target?: "server" | "client",
  ): Promise<CallResult> {
    return new Promise((resolve) => {
      const id = uuidv4();

      const timer = setTimeout(() => {
        const pending = pendingResults.get(id);
        if (pending) {
          resolve({
            success: false,
            error: "Execution timeout",
            logs: { [pending.target]: pending.runtimeLogs },
          });
          pendingResults.delete(id);
        }
      }, timeout * 1000);

      pendingResults.set(id, {
        resolve: (result) =>
          resolve(
            result as typeof resolve extends (r: infer R) => void ? R : never,
          ),
        timer,
        runtimeLogs: [],
        target: target ?? "server",
      });

      const ws = studioManager.getWs(studioId);
      if (!ws || ws.readyState !== 1) {
        clearTimeout(timer);
        pendingResults.delete(id);
        resolve({
          success: false,
          error: "Studio not connected via WebSocket",
        });
        return;
      }

      ws.send(
        serializeDownstreamMessage({
          type: "command",
          id,
          method,
          params: (params ?? {}) as Record<string, unknown>,
          target,
        }),
      );
    });
  }

  return {
    app,
    studioManager,
    pluginTools,
    hubMethodMap,
    subscriptionManager,
    pendingResults,
    toolWebPaths,
    resolveStudio,
    callStudio,
    addUIEvent,
  };
}

// ==================== Public API ====================

/**
 * 创建 Express app（不启动监听）。
 * 可注入依赖，便于测试。
 */
export function createApp(options: AppOptions): {
  app: express.Express;
  state: AppState;
} {
  const { studioManager, staticDir, pluginsDirs } = options;

  const app = express();
  app.use(express.json());

  if (staticDir) {
    app.use(express.static(staticDir));
  }

  // Plugin Web UI 静态服务
  let toolWebPaths: Readonly<Record<string, string>> = {};
  if (pluginsDirs && pluginsDirs.length > 0) {
    const pluginWebInfos = mountPluginWebRoutes(app, pluginsDirs);
    const merged: Record<string, string> = {};
    for (const info of pluginWebInfos) {
      console.log(`[HTTP] Plugin Web UI mounted: ${info.mountPath}`);
      Object.assign(merged, info.toolWebPaths);
    }
    toolWebPaths = merged;
  }

  // Internal state
  const pendingResults: Map<string, PendingResult> = new Map();
  const subscriptionManager =
    options.subscriptionManager ??
    new SubscriptionManager({
      onStudioSubscribe: (studioId, event) => {
        const ws = studioManager.getWs(studioId);
        if (ws && ws.readyState === 1) {
          ws.send(serializeDownstreamMessage({ type: "subscribe", event }));
        }
      },
      onStudioUnsubscribe: (studioId, event) => {
        const ws = studioManager.getWs(studioId);
        if (ws && ws.readyState === 1) {
          ws.send(serializeDownstreamMessage({ type: "unsubscribe", event }));
        }
      },
    });

  const uiEvents: UIEvent[] = [];
  const MAX_UI_EVENTS = 100;
  const waitingUIPolls: Set<Response> = new Set();

  function addUIEvent(type: string, data: unknown): void {
    const event: UIEvent = { type, data, timestamp: Date.now() };
    uiEvents.push(event);
    while (uiEvents.length > MAX_UI_EVENTS) {
      uiEvents.shift();
    }

    for (const res of waitingUIPolls) {
      try {
        res.json({ events: [event] });
      } catch {
        console.warn("[HTTP] UI event push failed (client disconnected)");
      }
    }
    waitingUIPolls.clear();
  }

  // Build route context and register all routes
  const ctx = createRouteContext(
    app,
    options,
    pendingResults,
    subscriptionManager,
    toolWebPaths,
    addUIEvent,
  );

  registerStudioRoutes(ctx);
  registerCallRoute(ctx);
  registerNotificationRoutes(ctx);
  registerUIRoutes(ctx, uiEvents, waitingUIPolls);
  registerStatusRoute(app);

  return {
    app,
    state: { pendingResults, subscriptionManager, addUIEvent },
  };
}

export function createHttpServer(port: number = 8080) {
  const manifests = discoverPluginManifestsMultiLevel({ cwd: process.cwd() });
  const pluginTools = manifests.flatMap((m) => m.tools ?? []);

  // 收集多级插件目录用于 Web UI 挂载
  // 高优先级在前：项目级 > 全局（scanPluginsWebDir 中先挂载的优先）
  const pluginsDirs: string[] = [];
  const projectPluginsDir = findProjectPluginsDir(process.cwd());
  if (projectPluginsDir) {
    pluginsDirs.push(projectPluginsDir);
  }
  pluginsDirs.push(getPluginsDir());

  const { app, state } = createApp({
    studioManager: defaultStudioManager,
    pluginTools,
    hubMethodMap: buildHubMethodMap(manifests),
    staticDir: path.join(__dirname, "../../public"),
    pluginsDirs,
  });

  const server = createServer(app);

  // WebSocket server 挂载到 HTTP server
  createWsServer({
    httpServer: server,
    studioManager: defaultStudioManager,
    pendingResults: state.pendingResults,
    subscriptionManager: state.subscriptionManager,
    onUIEvent: state.addUIEvent,
  });

  // 注册 dev server 子进程清理信号
  registerDevServerCleanup();

  server.listen(port, "127.0.0.1", () => {
    console.log(`🐉 Studio Hub running at http://localhost:${port}`);
    console.log(`   WebSocket ws://localhost:${port}`);
  });

  return server;
}

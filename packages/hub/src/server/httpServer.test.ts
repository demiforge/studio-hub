import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import { createApp, type AppState } from "./httpServer.js";
import { StudioManager } from "../hub/StudioManager.js";
import { SubscriptionManager } from "../hub/subscriptionManager.js";
import { buildHubMethodMap } from "../hub/hubMethods.js";
import type { StudioInfo } from "../types.js";
import type { PluginManifest } from "../hub/pluginTypes.js";
import type express from "express";

// Mock hubMethods: isHubMethod 使用真实实现, executeHubMethod 可被 mock
const mockExecuteHubMethod = vi.hoisted(() => vi.fn());
vi.mock("../hub/hubMethods.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../hub/hubMethods.js")>();
  return {
    ...actual,
    executeHubMethod: mockExecuteHubMethod,
  };
});

// game-control manifest for hub method tests
const gameControlManifest: PluginManifest = {
  name: "game-control",
  version: "1.0.0",
  description: "Game control",
  hubSide: true,
  tools: [
    {
      name: "startGame",
      description: "Start game",
      context: "edit",
      inputSchema: { type: "object" },
    },
    {
      name: "stopGame",
      description: "Stop game",
      context: "play",
      inputSchema: { type: "object" },
    },
  ],
};

// 用于测试的 studioInfo 工厂
function makeStudioInfo(overrides?: Partial<StudioInfo>): StudioInfo {
  return {
    placeId: 0,
    placeName: "TestPlace",
    gameId: 0,
    userId: 0,
    ...overrides,
  };
}

describe("httpServer", () => {
  let app: express.Express;
  let state: AppState;
  let studioManager: StudioManager;

  beforeEach(() => {
    studioManager = new StudioManager();
    const result = createApp({
      studioManager,
      pluginTools: [],
      hubMethodMap: buildHubMethodMap([gameControlManifest]),
    });
    app = result.app;
    state = result.state;
  });

  // ==================== GET /api/studios ====================

  describe("GET /api/studios", () => {
    it("无 Studio 时应返回空列表", async () => {
      const res = await request(app).get("/api/studios");

      expect(res.status).toBe(200);
      expect(res.body.studios).toEqual([]);
    });

    it("应列出已注册的 Studio", async () => {
      studioManager.register(makeStudioInfo());

      const res = await request(app).get("/api/studios");

      expect(res.body.studios).toHaveLength(1);
      expect(res.body.studios[0].id).toBe("local:TestPlace");
      expect(res.body.studios[0].placeName).toBe("TestPlace");
    });
  });

  // ==================== GET /api/studios/:id ====================

  describe("GET /api/studios/:id", () => {
    it("Studio 不存在时返回 404", async () => {
      const res = await request(app).get("/api/studios/local:NotExist");

      expect(res.status).toBe(404);
    });

    it("应返回 Studio 详情", async () => {
      studioManager.register(makeStudioInfo());

      const res = await request(app).get("/api/studios/local:TestPlace");

      expect(res.status).toBe(200);
      expect(res.body.placeName).toBe("TestPlace");
      expect(res.body.type).toBe("local");
    });
  });

  // ==================== GET /api/studios/:id/methods ====================

  describe("GET /api/studios/:id/methods", () => {
    it("应返回 Studio 注册的方法列表", async () => {
      const methods = [
        {
          name: "execute",
          description: "Execute code",
          inputSchema: { type: "object" as const, properties: {} },
        },
      ];

      studioManager.register(makeStudioInfo({ methods }));

      const res = await request(app).get(
        "/api/studios/local:TestPlace/methods",
      );

      expect(res.status).toBe(200);
      expect(res.body.methods).toHaveLength(1);
      expect(res.body.methods[0].name).toBe("execute");
    });
  });

  // ==================== POST /api/studios/:id/call ====================

  describe("POST /api/studios/:id/call", () => {
    it("缺少 method 应返回 400", async () => {
      const res = await request(app)
        .post("/api/studios/local:TestPlace/call")
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("method is required");
    });

    it("Studio 不存在应返回 404", async () => {
      const res = await request(app)
        .post("/api/studios/local:NotExist/call")
        .send({ method: "execute" });

      expect(res.status).toBe(404);
    });

    it("方法不可用应返回 400", async () => {
      studioManager.register(makeStudioInfo({ methods: [] }));

      const res = await request(app)
        .post("/api/studios/local:TestPlace/call")
        .send({ method: "nonExistent" });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain("Method not available");
    });

    it("无 WS 连接时应返回错误", async () => {
      const methods = [
        {
          name: "execute",
          description: "Execute Lua code",
          inputSchema: { type: "object" as const, properties: {} },
        },
      ];
      studioManager.register(makeStudioInfo({ methods }));

      const res = await request(app)
        .post("/api/studios/local:TestPlace/call")
        .send({ method: "execute", params: { code: "1+1" }, timeout: 1 });

      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain("WebSocket");
    });

    it("context 不匹配应返回 400", async () => {
      const methods = [
        {
          name: "getStudioInfo",
          description: "Get info",
          inputSchema: { type: "object" as const, properties: {} },
          context: "edit" as const,
        },
      ];

      studioManager.register(makeStudioInfo({ methods }));

      // 切换到 play 状态
      studioManager.updateGameState("local:TestPlace", "play");

      const res = await request(app)
        .post("/api/studios/local:TestPlace/call")
        .send({ method: "getStudioInfo", params: {} });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain("context");
    });
  });

  // ==================== Hub-side 方法 (startGame/stopGame) ====================

  describe("Hub-side 方法拦截", () => {
    beforeEach(async () => {
      studioManager.register(makeStudioInfo());
      mockExecuteHubMethod.mockReset();
    });

    it("startGame 在 edit 状态应成功调用", async () => {
      mockExecuteHubMethod.mockResolvedValue({
        success: true,
        result: "Game started",
      });

      const res = await request(app)
        .post("/api/studios/local:TestPlace/call")
        .send({ method: "startGame" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.result).toBe("Game started");
      expect(mockExecuteHubMethod).toHaveBeenCalledWith(
        "startGame",
        {},
        expect.objectContaining({ placeName: "TestPlace" }),
      );
    });

    it("startGame 成功后 gameState 应更新为 play", async () => {
      mockExecuteHubMethod.mockResolvedValue({
        success: true,
        result: "Game started",
      });

      await request(app)
        .post("/api/studios/local:TestPlace/call")
        .send({ method: "startGame" });

      const studio = studioManager.get("local:TestPlace");
      expect(studio!.gameState).toBe("play");
    });

    it("startGame 在 play 状态应返回 400", async () => {
      studioManager.updateGameState("local:TestPlace", "play");

      const res = await request(app)
        .post("/api/studios/local:TestPlace/call")
        .send({ method: "startGame" });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain("context");
      expect(mockExecuteHubMethod).not.toHaveBeenCalled();
    });

    it("stopGame 在 play 状态应成功调用", async () => {
      studioManager.updateGameState("local:TestPlace", "play");
      mockExecuteHubMethod.mockResolvedValue({
        success: true,
        result: "Game stopped",
      });

      const res = await request(app)
        .post("/api/studios/local:TestPlace/call")
        .send({ method: "stopGame" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.result).toBe("Game stopped");
    });

    it("stopGame 在 edit 状态应返回 400", async () => {
      const res = await request(app)
        .post("/api/studios/local:TestPlace/call")
        .send({ method: "stopGame" });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain("context");
      expect(mockExecuteHubMethod).not.toHaveBeenCalled();
    });

    it("Hub 方法执行异常应返回 500", async () => {
      mockExecuteHubMethod.mockRejectedValue(new Error("rspo crash"));

      const res = await request(app)
        .post("/api/studios/local:TestPlace/call")
        .send({ method: "startGame" });

      expect(res.status).toBe(500);
      expect(res.body.error).toContain("rspo crash");
    });
  });

  // ==================== GET /api/studios/:id/logs ====================

  describe("GET /api/studios/:id/logs", () => {
    it("Studio 不存在应返回 404", async () => {
      const res = await request(app).get("/api/studios/local:NotExist/logs");
      expect(res.status).toBe(404);
    });

    it("应返回 Studio 日志", async () => {
      studioManager.register(makeStudioInfo());

      studioManager.addLog("local:TestPlace", {
        timestamp: Date.now(),
        source: "test",
        level: "info",
        message: "Test log",
      });

      const res = await request(app).get("/api/studios/local:TestPlace/logs");

      expect(res.status).toBe(200);
      expect(res.body.logs).toHaveLength(1);
      expect(res.body.logs[0].message).toBe("Test log");
    });

    it("应支持 limit 查询参数", async () => {
      studioManager.register(makeStudioInfo());

      for (let i = 0; i < 5; i++) {
        studioManager.addLog("local:TestPlace", {
          timestamp: Date.now(),
          source: "test",
          level: "info",
          message: `Log ${i}`,
        });
      }

      const res = await request(app).get(
        "/api/studios/local:TestPlace/logs?limit=2",
      );

      expect(res.body.logs).toHaveLength(2);
    });
  });

  // ==================== Notification API ====================

  describe("POST /api/studios/:id/subscribe", () => {
    it("缺少参数应返回 400", async () => {
      const res = await request(app)
        .post("/api/studios/local:TestPlace/subscribe")
        .send({});
      expect(res.status).toBe(400);
    });

    it("Studio 不存在应返回 404", async () => {
      const res = await request(app)
        .post("/api/studios/local:NotExist/subscribe")
        .send({ event: "test", subscriberId: "sub-1" });
      expect(res.status).toBe(404);
    });

    it("应成功订阅事件", async () => {
      studioManager.register(makeStudioInfo());

      const res = await request(app)
        .post("/api/studios/local:TestPlace/subscribe")
        .send({ event: "selectionChanged", subscriberId: "sub-1" });

      expect(res.status).toBe(200);
      expect(res.body.event).toBe("selectionChanged");
      expect(res.body.subscriberId).toBe("sub-1");
    });
  });

  describe("POST /api/studios/:id/unsubscribe", () => {
    it("缺少参数应返回 400", async () => {
      const res = await request(app)
        .post("/api/studios/local:TestPlace/unsubscribe")
        .send({});
      expect(res.status).toBe(400);
    });

    it("Studio 不存在应返回 404", async () => {
      const res = await request(app)
        .post("/api/studios/local:NotExist/unsubscribe")
        .send({ event: "test", subscriberId: "sub-1" });
      expect(res.status).toBe(404);
    });

    it("应成功取消订阅事件", async () => {
      studioManager.register(makeStudioInfo());

      const res = await request(app)
        .post("/api/studios/local:TestPlace/unsubscribe")
        .send({ event: "selectionChanged", subscriberId: "sub-1" });

      expect(res.status).toBe(200);
      expect(res.body.event).toBe("selectionChanged");
      expect(res.body.subscriberId).toBe("sub-1");
    });
  });

  // ==================== UI API ====================

  describe("GET /api/ui/init", () => {
    it("应返回所有 Studio 的初始化数据", async () => {
      studioManager.register(makeStudioInfo());

      const res = await request(app).get("/api/ui/init");

      expect(res.status).toBe(200);
      expect(res.body.studios).toHaveLength(1);
      expect(res.body.studios[0].placeName).toBe("TestPlace");
    });

    it("无 Studio 时返回空列表", async () => {
      const res = await request(app).get("/api/ui/init");
      expect(res.status).toBe(200);
      expect(res.body.studios).toEqual([]);
    });
  });

  // ==================== resolveStudio 辅助 ====================

  describe("resolveStudio (via GET /api/studios/:id)", () => {
    it("应通过数字 ID 查找 place Studio", async () => {
      studioManager.register(makeStudioInfo({ placeId: 99999 }));

      const res = await request(app).get("/api/studios/99999");
      expect(res.status).toBe(200);
      expect(res.body.placeName).toBe("TestPlace");
    });

    it("应通过 place: 前缀查找 Studio", async () => {
      studioManager.register(makeStudioInfo({ placeId: 12345 }));

      const res = await request(app).get("/api/studios/place:12345");
      expect(res.status).toBe(200);
    });

    it("应通过 path: 前缀查找 Studio", async () => {
      studioManager.register(makeStudioInfo({ localPath: "/tmp/game.rbxl" }));

      const res = await request(app).get(
        "/api/studios/" + encodeURIComponent("path:/tmp/game.rbxl"),
      );
      expect(res.status).toBe(200);
    });

    it("应通过 placeName 查找（无前缀）", async () => {
      studioManager.register(makeStudioInfo({ placeName: "MyGame" }));

      const res = await request(app).get("/api/studios/MyGame");
      expect(res.status).toBe(200);
    });
  });
});

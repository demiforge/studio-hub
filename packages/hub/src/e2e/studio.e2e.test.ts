/**
 * E2E: Studio API 测试 — 验证 Hub ↔ Roblox Studio 全链路。
 *
 * 需要 Roblox Studio 已安装。通过 RUN_E2E=1 环境变量启用。
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import {
  shouldRunE2E,
  setupE2E,
  teardownE2E,
  rspo,
  waitFor,
  getStudioId,
  type E2EEnv,
} from "./e2eSetup.js";

describe.skipIf(!shouldRunE2E)("E2E: Studio API", () => {
  let env: E2EEnv;

  beforeAll(async () => {
    env = await setupE2E();
  }, 120_000);

  afterAll(async () => {
    if (env) await teardownE2E(env);
  }, 30_000);

  // ==================== 连接与方法注册 ====================

  it("Studio connects and reports methods", () => {
    const studio = env.studioManager.getAll()[0];
    expect(studio).toBeDefined();
    const methodNames = studio.methods.map((m) => m.name);
    expect(methodNames).toContain("execute");
    expect(methodNames).toContain("getStudioInfo");
  });

  // ==================== execute ====================

  it("execute return 1+1", async () => {
    const studioId = getStudioId(env.studioManager);
    const res = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "execute", params: { code: "return 1+1", mode: "eval" } });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.result).toBe(2);
  }, 15_000);

  it("execute Workspace query", async () => {
    const studioId = getStudioId(env.studioManager);
    const res = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({
        method: "execute",
        params: {
          code: 'local r={} for _,c in game:GetService("Workspace"):GetChildren() do table.insert(r,c.Name) end return r',
          mode: "eval",
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.result)).toBe(true);
    expect(res.body.result).toContain("Terrain");
  }, 15_000);

  it("execute syntax error returns error", async () => {
    const studioId = getStudioId(env.studioManager);
    const res = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "execute", params: { code: "return !!!invalid", mode: "eval" } });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(false);
  }, 15_000);

  // ==================== getStudioInfo ====================

  it("getStudioInfo returns localPath", async () => {
    const studioId = getStudioId(env.studioManager);
    const res = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "getStudioInfo", params: {} });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.localPath).toContain("game.rbxl");
  }, 15_000);

  // ==================== GET API 端点 ====================

  it("GET /api/studios returns connected studio", async () => {
    const res = await request(env.app).get("/api/studios");

    expect(res.status).toBe(200);
    expect(res.body.studios).toHaveLength(1);
    expect(res.body.studios[0].placeName).toBeDefined();
  });

  it("GET /api/studios/:id returns studio detail", async () => {
    const studioId = getStudioId(env.studioManager);
    const res = await request(env.app).get(
      `/api/studios/${encodeURIComponent(studioId)}`,
    );

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(studioId);
    expect(res.body.gameState).toBe("edit");
    expect(res.body.placeName).toBeDefined();
  });

  it("GET /api/studios/:id/methods returns method list", async () => {
    const studioId = getStudioId(env.studioManager);
    const res = await request(env.app).get(
      `/api/studios/${encodeURIComponent(studioId)}/methods`,
    );

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.methods)).toBe(true);
    const names = res.body.methods.map((m: { name: string }) => m.name);
    expect(names).toContain("execute");
  });

  it("GET /api/studios/nonexistent returns 404", async () => {
    const res = await request(env.app).get("/api/studios/local:nonexistent");
    expect(res.status).toBe(404);
  });

  // ==================== startGame / stopGame ====================

  it("startGame changes gameState to play", async () => {
    const studioId = getStudioId(env.studioManager);

    const res = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "startGame" });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    // gameState 应更新
    const studio = env.studioManager.get(studioId);
    expect(studio!.gameState).toBe("play");

    // 等待 Studio 完成 Play 启动
    await new Promise((r) => setTimeout(r, 5000));
  }, 90_000);

  it("startGame in play state returns 400", async () => {
    const studioId = getStudioId(env.studioManager);

    // 应该仍在 play 状态（上一个测试的结果）
    const studio = env.studioManager.get(studioId);
    expect(studio!.gameState).toBe("play");

    const res = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "startGame" });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("context");
  }, 15_000);

  it("execute works during play mode", async () => {
    const studioId = getStudioId(env.studioManager);

    const res = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "execute", params: { code: 'return "playing"', mode: "eval" } });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.result).toBe("playing");
  }, 15_000);

  it("stopGame changes gameState to edit", async () => {
    const studioId = getStudioId(env.studioManager);

    const res = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "stopGame" });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const studio = env.studioManager.get(studioId);
    expect(studio!.gameState).toBe("edit");

    // 等待 Studio 完成 Stop
    await new Promise((r) => setTimeout(r, 3000));
  }, 90_000);

  it("execute works after stop", async () => {
    const studioId = getStudioId(env.studioManager);

    const res = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "execute", params: { code: 'return "back to edit"', mode: "eval" } });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.result).toBe("back to edit");
  }, 15_000);

  // ==================== UI 事件 ====================

  it("UI init shows connected studio", async () => {
    const res = await request(env.app).get("/api/ui/init");

    expect(res.status).toBe(200);
    expect(res.body.studios).toHaveLength(1);
    expect(res.body.studios[0].gameState).toBe("edit");
    expect(res.body.studios[0].methods.length).toBeGreaterThan(0);
  });

  // ==================== 连接稳定性 ====================

  it("connection survives second Play→Stop cycle", async () => {
    const studio = env.studioManager.getAll()[0];
    const connectedAtBefore = studio.connectedAt;

    // 第二轮 Play
    rspo("game", "start", env.realPlacePath);
    await new Promise((r) => setTimeout(r, 5000));

    const studioId = getStudioId(env.studioManager);
    const res1 = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "execute", params: { code: 'return "cycle2 play"', mode: "eval" } });
    expect(res1.body.success).toBe(true);

    // Stop
    rspo("game", "stop", env.realPlacePath);
    await new Promise((r) => setTimeout(r, 3000));

    const res2 = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "execute", params: { code: 'return "cycle2 edit"', mode: "eval" } });
    expect(res2.body.success).toBe(true);

    // connectedAt 不应变化
    const studioAfter = env.studioManager.getAll()[0];
    expect(studioAfter.connectedAt).toEqual(connectedAtBefore);
  }, 90_000);
});

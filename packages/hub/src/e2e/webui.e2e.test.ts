/**
 * E2E: Web UI 浏览器测试 — 用 Playwright 验证 Hub Web UI 实时渲染。
 *
 * 需要 Roblox Studio 已安装 + Chromium。通过 RUN_E2E=1 环境变量启用。
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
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

describe.skipIf(!shouldRunE2E)("E2E: Web UI Browser", () => {
  let env: E2EEnv;
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    env = await setupE2E();
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
    await page.goto(`http://localhost:${env.port}`);

    // 等待 UI 初始化完成 — Hub status 变为 Connected
    await page.waitForSelector(".dot.online", { timeout: 10_000 });
  }, 120_000);

  afterAll(async () => {
    if (page) await page.close();
    if (browser) await browser.close();
    if (env) await teardownE2E(env);
  }, 30_000);

  // ==================== Hub 状态 ====================

  it("Hub status shows Connected", async () => {
    const dot = await page.$(".dot.online");
    expect(dot).not.toBeNull();

    const statusText = await page.textContent("#hubStatus span:last-child");
    expect(statusText).toBe("Connected");
  });

  // ==================== Studio 列表 ====================

  it("Studio card is rendered with correct info", async () => {
    const card = await page.$(".studio-card");
    expect(card).not.toBeNull();

    // 应该有 studio-name
    const name = await page.textContent(".studio-card .studio-name");
    expect(name).toBeTruthy();

    // 应该有 type badge
    const typeBadge = await page.$(".studio-card .badge.type-local");
    expect(typeBadge).not.toBeNull();

    // 应该有 state badge (edit)
    const stateBadge = await page.$(".studio-card .badge.state-edit");
    expect(stateBadge).not.toBeNull();
  });

  // ==================== Tool 选择器 ====================

  it("Tool buttons are rendered", async () => {
    const buttons = await page.$$(".tool-btn");
    expect(buttons.length).toBeGreaterThan(0);

    // 应包含 execute 和 getStudioInfo
    const names = await Promise.all(buttons.map((b) => b.textContent()));
    expect(names).toContain("execute");
    expect(names).toContain("getStudioInfo");
  });

  it("clicking execute shows code/mode form fields", async () => {
    // 点击 execute 按钮
    await page.click('.tool-btn[data-tool="execute"]');

    // 应该有 code 字段
    const codeField = await page.$("#field_code");
    expect(codeField).not.toBeNull();
  });

  it("clicking getStudioInfo shows No parameters", async () => {
    await page.click('.tool-btn[data-tool="getStudioInfo"]');

    const emptyState = await page.textContent(".tool-form .empty-state");
    expect(emptyState).toContain("No parameters");
  });

  // ==================== 执行工具 ====================

  it("execute return 42 shows success result", async () => {
    // 选择 execute
    await page.click('.tool-btn[data-tool="execute"]');
    await page.waitForSelector("#field_code");

    // 填写 code
    await page.fill("#field_code", "return 42");

    // 选择 mode = eval
    const modeField = await page.$("#field_mode");
    if (modeField) {
      await page.selectOption("#field_mode", "eval");
    }

    // 点击 Execute
    await page.click("#executeBtn");

    // 等待结果文本包含 "Success"（而非仅等 class，因为 Executing... 也有 success class）
    await page.waitForFunction(
      () => {
        const el = document.querySelector(".result-box");
        return el && el.textContent?.includes("Success");
      },
      { timeout: 15_000 },
    );

    const resultText = await page.textContent(".result-box");
    expect(resultText).toContain("Success");
    expect(resultText).toContain("42");
  }, 30_000);

  it("execute syntax error shows error result", async () => {
    await page.click('.tool-btn[data-tool="execute"]');
    await page.waitForSelector("#field_code");

    await page.fill("#field_code", "return !!!bad");

    const modeField = await page.$("#field_mode");
    if (modeField) {
      await page.selectOption("#field_mode", "eval");
    }

    await page.click("#executeBtn");

    // 等待结果文本包含 "Failed"
    await page.waitForFunction(
      () => {
        const el = document.querySelector(".result-box");
        return el && el.textContent?.includes("Failed");
      },
      { timeout: 15_000 },
    );

    const resultText = await page.textContent(".result-box");
    expect(resultText).toContain("Failed");
  }, 30_000);

  // ==================== gameState 实时更新 ====================

  it("startGame changes badge to state-play in real-time", async () => {
    // 通过 API 触发 startGame
    const studioId = getStudioId(env.studioManager);
    await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "startGame" });

    // 等待 UI 中 badge 变为 state-play
    await page.waitForSelector(".badge.state-play", { timeout: 15_000 });

    const badgeText = await page.textContent(".badge.state-play");
    expect(badgeText).toBe("play");

    // 等待 Studio 完成 Play
    await new Promise((r) => setTimeout(r, 5000));
  }, 90_000);

  it("stopGame changes badge to state-edit in real-time", async () => {
    const studioId = getStudioId(env.studioManager);
    await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "stopGame" });

    // 等待 UI 中 badge 变为 state-edit
    await page.waitForSelector(".badge.state-edit", { timeout: 15_000 });

    const badgeText = await page.textContent(".badge.state-edit");
    expect(badgeText).toBe("edit");

    await new Promise((r) => setTimeout(r, 3000));
  }, 90_000);

  // ==================== UI init 刷新 ====================

  it("page reload shows studio after reconnect", async () => {
    await page.reload();
    await page.waitForSelector(".dot.online", { timeout: 10_000 });

    // Studio card 仍在
    const card = await page.$(".studio-card");
    expect(card).not.toBeNull();
  }, 15_000);
});

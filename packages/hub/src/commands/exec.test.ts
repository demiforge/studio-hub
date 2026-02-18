import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { parseExecArgs, execCommand, showExecHelp } from "./exec.js";

describe("parseExecArgs", () => {
  let exitSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    exitSpy = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("method 作为第一位置参数", () => {
    const result = parseExecArgs(["node", "hub", "exec", "execute"]);
    expect(result).toEqual({ method: "execute" });
  });

  it("method + paramsJSON 两个位置参数", () => {
    const result = parseExecArgs([
      "node",
      "hub",
      "exec",
      "execute",
      '{"code":"return 1"}',
    ]);
    expect(result).toEqual({
      method: "execute",
      paramsJson: '{"code":"return 1"}',
    });
  });

  it("无参数方法（如 getStudioInfo）", () => {
    const result = parseExecArgs(["node", "hub", "exec", "getStudioInfo"]);
    expect(result).toEqual({ method: "getStudioInfo" });
  });

  it("--target 短参数 -t", () => {
    const result = parseExecArgs([
      "node",
      "hub",
      "exec",
      "execute",
      '{"code":"x"}',
      "-t",
      "server",
    ]);
    expect(result.target).toBe("server");
  });

  it("--target 长参数", () => {
    const result = parseExecArgs([
      "node",
      "hub",
      "exec",
      "execute",
      '{"code":"x"}',
      "--target",
      "client",
    ]);
    expect(result.target).toBe("client");
  });

  it("--studio 短参数 -s", () => {
    const result = parseExecArgs([
      "node",
      "hub",
      "exec",
      "execute",
      "-s",
      "local:MyGame",
    ]);
    expect(result.studioId).toBe("local:MyGame");
  });

  it("--studio 长参数", () => {
    const result = parseExecArgs([
      "node",
      "hub",
      "exec",
      "execute",
      "--studio",
      "place:123",
    ]);
    expect(result.studioId).toBe("place:123");
  });

  it("所有选项组合", () => {
    const result = parseExecArgs([
      "node",
      "hub",
      "exec",
      "execute",
      '{"code":"return 1"}',
      "--target",
      "server",
      "--studio",
      "local:MyGame",
    ]);
    expect(result).toEqual({
      method: "execute",
      paramsJson: '{"code":"return 1"}',
      target: "server",
      studioId: "local:MyGame",
    });
  });

  it("缺少 method 时调用 process.exit(1)", () => {
    expect(() => parseExecArgs(["node", "hub", "exec"])).toThrow("exit");
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("--target 后缺少值时调用 process.exit(1)", () => {
    expect(() =>
      parseExecArgs(["node", "hub", "exec", "execute", "--target"]),
    ).toThrow("exit");
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("--studio 后缺少值时调用 process.exit(1)", () => {
    expect(() =>
      parseExecArgs(["node", "hub", "exec", "execute", "--studio"]),
    ).toThrow("exit");
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});

describe("execCommand", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  let origIsTTY: boolean | undefined;

  beforeEach(() => {
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    exitSpy = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("process.exit");
    });
    // 防止 execCommand 尝试读取 stdin
    origIsTTY = process.stdin.isTTY;
    Object.defineProperty(process.stdin, "isTTY", {
      value: true,
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(process.stdin, "isTTY", {
      value: origIsTTY,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it("单 Studio 自动选择并调用成功", async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (
        String(url).includes("/api/studios") &&
        !String(url).includes("/call")
      ) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              studios: [{ id: "local:Test", placeName: "Test" }],
            }),
        });
      }
      return Promise.resolve({
        json: () => Promise.resolve({ success: true, result: 42 }),
      });
    });

    await execCommand({
      method: "execute",
      paramsJson: '{"code":"return 42"}',
    });

    const output = logSpy.mock.calls.map((c: unknown[]) => c[0]).join("\n");
    expect(output).toContain("42");
  });

  it("无参数方法调用成功", async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (
        String(url).includes("/api/studios") &&
        !String(url).includes("/call")
      ) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              studios: [{ id: "local:Test", placeName: "Test" }],
            }),
        });
      }
      return Promise.resolve({
        json: () => Promise.resolve({ success: true, result: { placeId: 0 } }),
      });
    });

    await execCommand({ method: "getStudioInfo" });

    const output = logSpy.mock.calls.map((c: unknown[]) => c[0]).join("\n");
    expect(output).toContain("placeId");
  });

  it("调用失败显示错误信息", async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (
        String(url).includes("/api/studios") &&
        !String(url).includes("/call")
      ) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              studios: [{ id: "local:Test", placeName: "Test" }],
            }),
        });
      }
      return Promise.resolve({
        json: () => Promise.resolve({ success: false, error: "Syntax error" }),
      });
    });

    await expect(
      execCommand({ method: "execute", paramsJson: '{"code":"bad"}' }),
    ).rejects.toThrow("process.exit");

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("Syntax error"),
    );
  });

  it("Hub 未运行时报错", async () => {
    globalThis.fetch = vi
      .fn()
      .mockRejectedValue(new Error("Connection refused"));

    await expect(execCommand({ method: "execute" })).rejects.toThrow(
      "process.exit",
    );

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("Hub 服务未运行"),
    );
  });

  it("无 Studio 连接时报错", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ studios: [] }),
    });

    await expect(execCommand({ method: "execute" })).rejects.toThrow(
      "process.exit",
    );

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("没有连接的 Studio"),
    );
  });

  it("--target 参数传递到请求体", async () => {
    let capturedBody: string | undefined;
    globalThis.fetch = vi
      .fn()
      .mockImplementation((url: string, opts?: RequestInit) => {
        if (
          String(url).includes("/api/studios") &&
          !String(url).includes("/call")
        ) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                studios: [{ id: "local:Test", placeName: "Test" }],
              }),
          });
        }
        capturedBody = opts?.body as string;
        return Promise.resolve({
          json: () => Promise.resolve({ success: true, result: "ok" }),
        });
      });

    await execCommand({
      method: "execute",
      paramsJson: '{"code":"x"}',
      target: "server",
    });

    const body = JSON.parse(capturedBody!);
    expect(body.target).toBe("server");
    expect(body.method).toBe("execute");
  });
});

describe("showExecHelp", () => {
  it("输出帮助信息包含关键内容", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    showExecHelp();
    const output = logSpy.mock.calls.map((c: unknown[]) => c[0]).join("\n");
    expect(output).toContain("exec");
    expect(output).toContain("method");
    expect(output).toContain("--target");
    expect(output).toContain("--studio");
    expect(output).toContain("getStudioInfo");
    expect(output).toContain("startGame");
    logSpy.mockRestore();
  });
});

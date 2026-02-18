import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import os from "os";

// Mock hubPaths before importing the module under test
vi.mock("./hubPaths.js", () => ({
  getPluginsDir: vi.fn(),
}));

import {
  discoverPluginTools,
  discoverGlobalPlugins,
  findProjectPluginsDir,
  discoverPluginToolsMultiLevel,
  discoverPluginManifestsMultiLevel,
} from "./pluginDiscovery.js";
import { getPluginsDir } from "./hubPaths.js";

const mockedGetPluginsDir = vi.mocked(getPluginsDir);

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "hub-plugin-test-"));
}

function writePluginJson(
  pluginsDir: string,
  pluginName: string,
  manifest: Record<string, unknown>,
): void {
  const manifestDir = path.join(pluginsDir, pluginName, ".studio-hub-plugin");
  fs.mkdirSync(manifestDir, { recursive: true });
  fs.writeFileSync(
    path.join(manifestDir, "plugin.json"),
    JSON.stringify(manifest),
  );
}

describe("pluginDiscovery", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = makeTempDir();
    mockedGetPluginsDir.mockReturnValue(tempDir);
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe("discoverPluginTools", () => {
    it("plugins 目录不存在时返回空数组", () => {
      mockedGetPluginsDir.mockReturnValue(path.join(tempDir, "nonexistent"));

      const tools = discoverPluginTools();

      expect(tools).toEqual([]);
    });

    it("plugins 目录为空时返回空数组", () => {
      const tools = discoverPluginTools();

      expect(tools).toEqual([]);
    });

    it("从含 tools 字段的 plugin.json 发现工具", () => {
      writePluginJson(tempDir, "my-plugin", {
        name: "my-plugin",
        version: "1.0.0",
        description: "Test plugin",
        tools: [
          {
            name: "doSomething",
            description: "Does something",
            inputSchema: {
              type: "object",
              properties: { code: { type: "string" } },
              required: ["code"],
            },
          },
        ],
      });

      const tools = discoverPluginTools();

      expect(tools).toHaveLength(1);
      expect(tools[0]).toEqual({
        name: "doSomething",
        description: "Does something",
        inputSchema: {
          type: "object",
          properties: { code: { type: "string" } },
          required: ["code"],
        },
      });
    });

    it("跳过没有 plugin.json 的目录", () => {
      // 创建一个空的插件目录（无 plugin.json）
      fs.mkdirSync(path.join(tempDir, "empty-plugin"), { recursive: true });

      // 创建一个有效的插件目录
      writePluginJson(tempDir, "valid-plugin", {
        name: "valid-plugin",
        version: "1.0.0",
        description: "Valid",
        tools: [
          {
            name: "tool-a",
            description: "A",
            inputSchema: { type: "object" },
          },
        ],
      });

      const tools = discoverPluginTools();

      expect(tools).toHaveLength(1);
      expect(tools[0]!.name).toBe("tool-a");
    });

    it("跳过无效 JSON 文件", () => {
      const manifestDir = path.join(
        tempDir,
        "bad-plugin",
        ".studio-hub-plugin",
      );
      fs.mkdirSync(manifestDir, { recursive: true });
      fs.writeFileSync(
        path.join(manifestDir, "plugin.json"),
        "NOT VALID JSON {{{",
      );

      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      const tools = discoverPluginTools();

      expect(tools).toEqual([]);
      expect(consoleSpy).toHaveBeenCalledOnce();
      consoleSpy.mockRestore();
    });

    it("从多个插件目录中发现所有工具", () => {
      writePluginJson(tempDir, "plugin-a", {
        name: "plugin-a",
        version: "1.0.0",
        description: "A",
        tools: [
          {
            name: "tool-1",
            description: "T1",
            inputSchema: { type: "object" },
          },
          {
            name: "tool-2",
            description: "T2",
            inputSchema: { type: "object" },
          },
        ],
      });
      writePluginJson(tempDir, "plugin-b", {
        name: "plugin-b",
        version: "2.0.0",
        description: "B",
        tools: [
          {
            name: "tool-3",
            description: "T3",
            inputSchema: { type: "object" },
          },
        ],
      });

      const tools = discoverPluginTools();

      expect(tools).toHaveLength(3);
      const names = tools.map((t) => t.name);
      expect(names).toContain("tool-1");
      expect(names).toContain("tool-2");
      expect(names).toContain("tool-3");
    });
  });

  describe("findProjectPluginsDir", () => {
    it("在当前目录找到 .studio-hub/plugins/", () => {
      const projectPlugins = path.join(tempDir, ".studio-hub", "plugins");
      fs.mkdirSync(projectPlugins, { recursive: true });

      const result = findProjectPluginsDir(tempDir);

      expect(result).toBe(projectPlugins);
    });

    it("向上查找祖先目录中的 .studio-hub/plugins/", () => {
      const projectPlugins = path.join(tempDir, ".studio-hub", "plugins");
      fs.mkdirSync(projectPlugins, { recursive: true });
      const subDir = path.join(tempDir, "levels", "world1");
      fs.mkdirSync(subDir, { recursive: true });

      const result = findProjectPluginsDir(subDir);

      expect(result).toBe(projectPlugins);
    });

    it("找不到时返回 null", () => {
      const emptyDir = makeTempDir();

      const result = findProjectPluginsDir(emptyDir);

      expect(result).toBeNull();
      fs.rmSync(emptyDir, { recursive: true, force: true });
    });
  });

  describe("discoverPluginToolsMultiLevel", () => {
    it("全局插件工具被返回", () => {
      writePluginJson(tempDir, "global-plugin", {
        name: "global-plugin",
        version: "1.0.0",
        description: "Global",
        tools: [
          {
            name: "globalTool",
            description: "Global tool",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      });

      const tools = discoverPluginToolsMultiLevel({ cwd: "/nonexistent" });

      expect(tools).toHaveLength(1);
      expect(tools[0]!.name).toBe("globalTool");
    });

    it("项目级同名插件完整覆盖全局级（所有工具替换）", () => {
      // 全局：my-plugin 有 tool-a 和 tool-b
      writePluginJson(tempDir, "my-plugin", {
        name: "my-plugin",
        version: "1.0.0",
        description: "Global version",
        tools: [
          {
            name: "tool-a",
            description: "Global A",
            inputSchema: { type: "object", properties: {} },
          },
          {
            name: "tool-b",
            description: "Global B",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      });

      // 项目级：my-plugin 只有 tool-c（完整覆盖全局的 tool-a/tool-b）
      const projectDir = makeTempDir();
      const projectPlugins = path.join(projectDir, ".studio-hub", "plugins");
      writePluginJson(projectPlugins, "my-plugin", {
        name: "my-plugin",
        version: "2.0.0",
        description: "Project version",
        tools: [
          {
            name: "tool-c",
            description: "Project C",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      });

      const tools = discoverPluginToolsMultiLevel({ cwd: projectDir });

      // 项目级完整覆盖全局级：只有 tool-c，没有 tool-a/tool-b
      expect(tools).toHaveLength(1);
      expect(tools[0]!.name).toBe("tool-c");
      expect(tools[0]!.description).toBe("Project C");

      fs.rmSync(projectDir, { recursive: true, force: true });
    });

    it("CLI extraPluginDirs 覆盖全局和项目级", () => {
      // 全局
      writePluginJson(tempDir, "my-plugin", {
        name: "my-plugin",
        version: "1.0.0",
        description: "Global",
        tools: [
          {
            name: "tool",
            description: "Global",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      });

      // CLI
      const cliDir = makeTempDir();
      writePluginJson(cliDir, "my-plugin", {
        name: "my-plugin",
        version: "3.0.0",
        description: "CLI",
        tools: [
          {
            name: "tool",
            description: "CLI",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      });

      const tools = discoverPluginToolsMultiLevel({
        cwd: "/nonexistent",
        extraPluginDirs: [cliDir],
      });

      expect(tools).toHaveLength(1);
      expect(tools[0]!.description).toBe("CLI");

      fs.rmSync(cliDir, { recursive: true, force: true });
    });

    it("三级合并不同名插件全部保留", () => {
      // 全局
      writePluginJson(tempDir, "plugin-a", {
        name: "plugin-a",
        version: "1.0.0",
        description: "A",
        tools: [
          {
            name: "toolA",
            description: "A",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      });

      // CLI
      const cliDir = makeTempDir();
      writePluginJson(cliDir, "plugin-b", {
        name: "plugin-b",
        version: "1.0.0",
        description: "B",
        tools: [
          {
            name: "toolB",
            description: "B",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      });

      const tools = discoverPluginToolsMultiLevel({
        cwd: "/nonexistent",
        extraPluginDirs: [cliDir],
      });

      expect(tools).toHaveLength(2);
      const names = tools.map((t) => t.name);
      expect(names).toContain("toolA");
      expect(names).toContain("toolB");

      fs.rmSync(cliDir, { recursive: true, force: true });
    });

    it("三级合并后同名插件只保留最高优先级的全部工具", () => {
      // 全局：my-plugin v1 有 tool-x
      writePluginJson(tempDir, "my-plugin", {
        name: "my-plugin",
        version: "1.0.0",
        description: "Global",
        tools: [
          {
            name: "tool-x",
            description: "Global X",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      });
      // 全局：other-plugin 有 tool-other
      writePluginJson(tempDir, "other-plugin", {
        name: "other-plugin",
        version: "1.0.0",
        description: "Other",
        tools: [
          {
            name: "tool-other",
            description: "Other",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      });

      // CLI：my-plugin v3 有 tool-y 和 tool-z
      const cliDir = makeTempDir();
      writePluginJson(cliDir, "my-plugin", {
        name: "my-plugin",
        version: "3.0.0",
        description: "CLI",
        tools: [
          {
            name: "tool-y",
            description: "CLI Y",
            inputSchema: { type: "object", properties: {} },
          },
          {
            name: "tool-z",
            description: "CLI Z",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      });

      const tools = discoverPluginToolsMultiLevel({
        cwd: "/nonexistent",
        extraPluginDirs: [cliDir],
      });

      // other-plugin 的 tool-other 保留
      // my-plugin 的 tool-x 被 CLI 版本完整覆盖，只剩 tool-y 和 tool-z
      expect(tools).toHaveLength(3);
      const names = tools.map((t) => t.name);
      expect(names).toContain("tool-other");
      expect(names).toContain("tool-y");
      expect(names).toContain("tool-z");
      expect(names).not.toContain("tool-x");

      fs.rmSync(cliDir, { recursive: true, force: true });
    });
  });

  describe("discoverPluginManifestsMultiLevel", () => {
    it("按插件名去重，项目级覆盖全局级", () => {
      // 全局
      writePluginJson(tempDir, "my-plugin", {
        name: "my-plugin",
        version: "1.0.0",
        description: "Global",
        tools: [],
      });

      // 项目级
      const projectDir = makeTempDir();
      const projectPlugins = path.join(projectDir, ".studio-hub", "plugins");
      writePluginJson(projectPlugins, "my-plugin", {
        name: "my-plugin",
        version: "2.0.0",
        description: "Project",
        tools: [],
      });

      const manifests = discoverPluginManifestsMultiLevel({ cwd: projectDir });

      expect(manifests).toHaveLength(1);
      expect(manifests[0]!.version).toBe("2.0.0");
      expect(manifests[0]!.description).toBe("Project");

      fs.rmSync(projectDir, { recursive: true, force: true });
    });
  });

  describe("discoverGlobalPlugins", () => {
    it("返回 PluginManifest 对象数组", () => {
      writePluginJson(tempDir, "my-plugin", {
        name: "my-plugin",
        version: "1.0.0",
        description: "A test plugin",
        tools: [
          {
            name: "exec",
            description: "Execute",
            inputSchema: { type: "object" },
          },
        ],
      });

      const manifests = discoverGlobalPlugins();

      expect(manifests).toHaveLength(1);
      expect(manifests[0]).toMatchObject({
        name: "my-plugin",
        version: "1.0.0",
        description: "A test plugin",
      });
      expect(manifests[0]!.tools).toHaveLength(1);
    });

    it("没有 tools 字段的插件仍返回有效 manifest", () => {
      writePluginJson(tempDir, "no-tools-plugin", {
        name: "no-tools-plugin",
        version: "0.1.0",
        description: "Plugin without tools",
      });

      const manifests = discoverGlobalPlugins();

      expect(manifests).toHaveLength(1);
      expect(manifests[0]).toMatchObject({
        name: "no-tools-plugin",
        version: "0.1.0",
        description: "Plugin without tools",
      });
      expect(manifests[0]!.tools).toBeUndefined();
    });
  });
});

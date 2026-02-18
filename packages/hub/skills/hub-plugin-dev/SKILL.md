---
name: hub-plugin-dev
description: This skill should be used when the user asks to "create a Hub plugin", "write a runtime plugin", "develop Hub extension", "register handler", "use Runtime API", "publish Hub plugin", "plugin.json format", "x-file parameter", or needs guidance on developing Lua plugins for Roblox Studio Hub, understanding the Runtime API, or setting up plugin project structure.
version: 1.0.0
---

# Hub Plugin Development

Guide for creating Lua plugins that extend Roblox Studio Hub's capabilities.

## Plugin Structure

```
my-plugin/
├── plugin.json              # Plugin manifest (required)
├── default.project.json     # Rojo project config (required for Lua plugins)
└── src/
    └── init.lua             # Plugin entry point
```

## plugin.json Specification

```json
{
  "name": "my-plugin",
  "version": "1.0.0",
  "description": "What this plugin does",
  "author": "your-name",
  "entry": "src/init.lua",
  "license": "MIT",
  "keywords": ["relevant", "tags"],
  "dependencies": ["other-plugin"],
  "tools": [
    {
      "name": "myTool",
      "description": "Tool description for MCP discovery",
      "inputSchema": {
        "type": "object",
        "properties": {
          "param1": { "type": "string", "description": "Parameter description" },
          "fileContent": { "type": "string", "description": "File content", "x-file": true }
        },
        "required": ["param1"]
      }
    }
  ]
}
```

### Key Fields

| Field | Required | Description |
|-------|----------|-------------|
| `name` | Yes | Unique plugin name (kebab-case) |
| `version` | Yes | Semver version |
| `description` | Yes | Brief description |
| `entry` | For Lua plugins | Lua entry point relative to plugin root |
| `dependencies` | No | Array of plugin names this depends on |
| `tools` | For MCP | Tool descriptors for static MCP discovery |

### x-file Parameter

When a tool parameter has `"x-file": true`, Hub automatically:
1. Accepts `file://` URIs as input
2. Reads the file content and replaces the URI with actual content
3. Works uniformly across CLI, API, and MCP

## default.project.json

```json
{
  "name": "my-plugin",
  "tree": {
    "$className": "ModuleScript",
    "$path": "src"
  }
}
```

## Lua Plugin Entry Point

### Simple Format (no dependencies)

```lua
return function(runtime)
    runtime:registerHandler({
        name = "myTool",
        description = "What this tool does",
        inputSchema = {
            type = "object",
            properties = {
                param1 = { type = "string", description = "A parameter" }
            },
            required = { "param1" }
        },
        context = "both",  -- "edit" | "play" | "both"
    }, function(params)
        local param1 = params.param1
        -- Your logic here
        return { success = true, result = param1 }
    end)
end
```

### New Format (with dependencies)

```lua
return {
    dependencies = { "execute" },
    init = function(runtime)
        runtime:registerHandler({
            name = "myTool",
            description = "Uses execute plugin",
            inputSchema = { type = "object", properties = {} },
        }, function(params)
            -- Call another plugin's method
            local result = runtime:call("execute", {
                code = "return 1 + 1",
                mode = "eval"
            })
            return result
        end)
    end
}
```

## Runtime API Reference

See `references/runtime-api.md` for the complete API.

### Core Methods

```lua
-- Register a command handler
runtime:registerHandler(descriptor, handler)
  -- descriptor.name: string (required)
  -- descriptor.description: string (required)
  -- descriptor.inputSchema: table (required)
  -- descriptor.context: "edit" | "play" | "both" (default: "both")

-- Call another plugin's method
runtime:call(method, params?)  -- throws on error

-- Execute a handler (returns success, result)
runtime:executeHandler(method, params)  -- pcall wrapper

-- Get all registered methods
runtime:getAvailableMethods()
```

### Notification API

```lua
-- Register a notification event
runtime:registerNotification(event, setupFn)
  -- setupFn receives runtime, returns cleanup function
  -- Called when first subscriber subscribes

-- Emit a notification
runtime:notify(event, data)
  -- Sends to all subscribers via WebSocket

-- Example: Selection change notification
runtime:registerNotification("selectionChanged", function(rt)
    local Selection = game:GetService("Selection")
    local conn = Selection.SelectionChanged:Connect(function()
        local selected = Selection:Get()
        local names = {}
        for _, obj in selected do
            table.insert(names, obj:GetFullName())
        end
        rt:notify("selectionChanged", { items = names })
    end)
    -- Return cleanup function
    return function()
        conn:Disconnect()
    end
end)
```

### Context Field

Controls when a handler is available:

| Context | Available in Edit | Available in Play |
|---------|-------------------|-------------------|
| `"edit"` | Yes | No |
| `"play"` | No | Yes |
| `"both"` | Yes | Yes |

Hub 根据 Studio 当前的 `gameState` 过滤可调用的方法。

## Handler Return Values

Handler 返回值通过 `HttpService:JSONEncode` 序列化后传回 Hub。

**规则**:
- 返回 table/string/number/boolean/nil 均可
- 不可序列化的值（Instance, Vector3 等）自动 `tostring()`
- 抛出 error 会被 pcall 捕获并作为错误返回

```lua
-- Good: 可序列化的返回值
return { count = 42, items = {"a", "b"} }

-- Good: 主动转换 Instance
local part = workspace:FindFirstChild("Part")
return {
    name = part.Name,
    position = { part.Position.X, part.Position.Y, part.Position.Z }
}

-- Bad: Instance 不可直接 JSON 序列化
return workspace:GetChildren()  -- 会被 tostring() 转换
```

## Plugin Installation

### Development (Local)

```bash
# 方式 1: --plugin-dir 标志
roblox-studio-hub open game.rbxl --plugin-dir ./my-plugin-dir

# 方式 2: 项目级 .roblox-studio-hub/plugins/
# 将插件放在项目根目录的 .roblox-studio-hub/plugins/ 下
```

### Distribution

```bash
# 用户从 marketplace 安装
roblox-studio-hub plugin install my-plugin

# 或从 GitHub 仓库安装
roblox-studio-hub plugin install owner/repo
```

## Plugin Loading Order

1. Hub 使用 `rojo build` 将每个插件编译为 `.rbxm`
2. `inject-runtime.luau` 将所有 `.rbxm` 注入到 `ReplicatedStorage.__HubRuntime__.plugins/`
3. Runtime 加载时：
   - 扫描 `plugins/` 下的所有 ModuleScript
   - 对新格式解析 `dependencies`
   - 拓扑排序确定加载顺序
   - 依次调用 `init(runtime)`

## 插件测试策略（三层）

```
Unit Test → Mock Studio E2E → rspo 真机 E2E
  纯逻辑      模拟 Studio        真实 Studio
  最快        无需 Studio,CI 友好   最终验证
```

插件测试放在插件项目目录内（如 `tests/`），不放在 mock-studio。

**TestHarness 是 Lune 专用**，依赖 `@lune/roblox`、`@lune/fs`、`roblox.implementMethod()` 等 Lune API，不能在真实 Studio 中运行。真实 Studio 中 Runtime 和插件由 Hub 注入，测试通过 Hub API / WebSocket 调用（第三层）。

### 第一层：Unit Test

纯 Lua 逻辑测试，不依赖 Studio 环境（如解析函数、格式化函数）。

### 第二层：Mock Studio E2E（优先）

mock-studio 提供 **TestHarness** API，将 ~141 行测试样板降到 3-5 行。
无需启动真实 Studio，CI/CD 可直接运行。

#### 设置测试环境（脚手架）

将以下文件从 Hub 插件拷贝到用户项目：

**源文件（`${CLAUDE_PLUGIN_ROOT}` 下）：**
| 源 | 目标 | 说明 |
|----|------|------|
| `packages/mock-studio/lib/test-harness.luau` | `vendor/mock-studio/test-harness.luau` | TestHarness API |
| `packages/mock-studio/lib/mock-roblox.luau` | `vendor/mock-studio/mock-roblox.luau` | Mock 环境 |
| `packages/runtime/src/init.lua` | `runtime/init.lua` | Hub Runtime |

**创建 `.luaurc`**（项目根目录）：
```json
{
    "aliases": {
        "mock-studio": "./vendor/mock-studio"
    }
}
```

脚手架后项目结构：
```
my-plugin/
├── .luaurc                          # @mock-studio alias
├── plugin.json
├── default.project.json
├── runtime/
│   └── init.lua                     # 从 Hub 拷贝
├── vendor/
│   └── mock-studio/
│       ├── test-harness.luau        # 从 Hub 拷贝
│       └── mock-roblox.luau         # 从 Hub 拷贝
├── src/
│   └── init.lua
└── tests/
    └── test-plugin.luau
```

#### TestHarness API

```lua
local TestHarness = require("@mock-studio/test-harness")

-- 纯 Runtime 测试（不加载外部插件）
local env = TestHarness.create({ placeName = "TestPlace" })
env.runtime:registerHandler({...}, handler)

-- 加载 .lua 源文件插件（无 Wally 依赖）
local env = TestHarness.createWithPlugin("src/init.lua", {
    placeName = "TestPlace",
})

-- 加载 .rbxm 插件（有 Wally 依赖，如 TestEZ）
local env = TestHarness.createWithModel("my-plugin.rbxm", {
    placeName = "TestPlace",
})
```

**Runtime 路径解析**：自动搜索 `packages/runtime/src/init.lua`（monorepo）→ `runtime/init.lua`（独立项目）。也可显式指定：
```lua
TestHarness.create({ runtimePath = "path/to/runtime/init.lua" })
```

#### env 对象

| 字段/方法 | 说明 |
|-----------|------|
| `env.game` | Mock game proxy（含 ReplicatedStorage、RunService 等） |
| `env.runtime` | 已加载的 Runtime 实例 |
| `env.controller` | MockController（`setGameState("edit"\|"play")`） |
| `env.instanceRequire` | Roblox-style require（用于 ModuleScript） |
| `env:executeHandler(method, params)` | 快捷方法，pcall 包装 |
| `env:call(method, params)` | 快捷方法，throws on error |
| `env:createModuleScript(name, source, parent)` | 创建 ModuleScript fixture |
| `env:createFolder(name, parent)` | 创建 Folder fixture |

#### 完整测试示例

```lua
local TestHarness = require("@mock-studio/test-harness")
local process = require("@lune/process")

-- 加载源文件插件（自动找 runtime/init.lua）
local env = TestHarness.createWithPlugin(
    process.cwd .. "/src/init.lua",
    { placeName = "TestPlace" }
)

-- 执行并断言
local ok, result = env:executeHandler("myTool", { param1 = "test" })
assert(ok, "Handler should succeed: " .. tostring(result))
assert(result.success, "Should succeed")
print("PASS")
process.exit(0)
```

TestHarness 内部自动处理：instanceRequire、sharedGlobals（`_G` 兜底）、
stdGlobals（含 `debug`、`tick`）、TestService:Error mock、Runtime 加载。

### 第三层：rspo 真机 E2E

Mock 测试通过后，撰写真机 E2E 测试验证 Hub ↔ Studio 全链路。

#### E2E 测试流程

```
injectRuntime → 启动 Hub server → rspo open → 等 WS 连接 → 调用 handler → 断言 → rspo close
```

#### 脚手架

从 `${CLAUDE_PLUGIN_ROOT}` 拷贝 E2E 基础设施到插件项目：

| 源 | 目标 | 说明 |
|----|------|------|
| `packages/hub/src/e2e/e2eSetup.ts` | `tests/e2e/e2eSetup.ts` | Setup/teardown 工具 |
| `tests/game.rbxl` | `tests/game.rbxl` | Place fixture |

**注意**：E2E 测试需要 `@white-dragon-tools/roblox-studio-hub` 作为 devDependency，
以及真实 Roblox Studio 已安装。通过 `RUN_E2E=1` 环境变量启用。

#### E2E 测试示例

参考 `${CLAUDE_PLUGIN_ROOT}/packages/hub/src/e2e/e2eSetup.ts` 了解完整 setup 模式。

```typescript
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import {
  shouldRunE2E,
  setupE2E,
  teardownE2E,
  getStudioId,
  type E2EEnv,
} from "./e2eSetup.js";

describe.skipIf(!shouldRunE2E)("E2E: my-plugin", () => {
  let env: E2EEnv;

  beforeAll(async () => {
    // setupE2E 接受 extraPluginDirs 注入插件
    env = await setupE2E({
      extraPluginDirs: [process.cwd()],  // 插件项目根目录
    });
  }, 120_000);

  afterAll(async () => {
    if (env) await teardownE2E(env);
  }, 30_000);

  it("plugin handler is registered", () => {
    const studio = env.studioManager.getAll()[0];
    const names = studio.methods.map((m) => m.name);
    expect(names).toContain("hello");
  });

  it("hello handler returns greeting", async () => {
    const studioId = getStudioId(env.studioManager);
    const res = await request(env.app)
      .post(`/api/studios/${encodeURIComponent(studioId)}/call`)
      .send({ method: "hello", params: { name: "World" } });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe("Hello, World!");
  }, 15_000);
});
```

#### 运行 E2E 测试

```bash
# 需要真实 Roblox Studio
RUN_E2E=1 npx vitest run tests/e2e/
```

#### 开发流程总结

```
1. 写 mock 测试 (TestHarness)     → lune run tests/test-plugin
2. mock 通过后，写 E2E 测试        → RUN_E2E=1 npx vitest run tests/e2e/
3. 两层都通过 → 插件可发布
```

### darklua 构建流水线

插件有 Wally 依赖时，源码用路径 require，darklua 编译为 Roblox require：

```bash
# 1. 生成 sourcemap（dev.project.json 指向 src/）
rojo sourcemap dev.project.json -o sourcemap.json
# 2. darklua 转换 require 风格（path → roblox）
darklua process src/ dist/
# 3. 构建 .rbxm（default.project.json 指向 dist/）
rojo build default.project.json -o my-plugin.rbxm
```

`.darklua.json` 配置：
```json
{
  "process": [{
    "rule": "convert_require",
    "current": { "name": "path", "sources": { "@Packages": "Packages/" } },
    "target": { "name": "roblox", "rojo_sourcemap": "sourcemap.json", "indexing_style": "find_first_child" }
  }]
}
```

需要两个 Rojo 项目文件：
- `dev.project.json`：指向 `src/`（用于 sourcemap 生成）
- `default.project.json`：指向 `dist/`（用于 .rbxm 构建）

## Best Practices

1. **handler 必须同步返回** — 避免在 handler 中使用 `task.wait()` 超过几秒
2. **用 pcall 保护外部调用** — DataStore、HttpService 等可能失败
3. **context 要准确** — 仅在需要的模式下暴露方法
4. **inputSchema 要完整** — MCP 工具发现依赖准确的 schema
5. **tools[] 要与 registerHandler 一致** — MCP 静态发现用 plugin.json，运行时用 Lua 注册
6. **测试归属于插件项目** — 放在插件自己的 `tests/` 目录
7. **测试三层递进** — unit test → mock-studio e2e → rspo 真机 e2e
8. **不 mock 第三方库业务逻辑** — 从 .rbxm 加载真实代码测试
9. **用 TestHarness 测试** — `require("@mock-studio/test-harness")`，不要直接 require 内部模块（如 `lib/mock-roblox`）

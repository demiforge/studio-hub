---
name: roblox-studio-hub
description: This skill should be used when the user asks to "execute Lua code in Roblox Studio", "run code in Studio", "test Lua script", "connect to Studio Hub", "manage Studio instances", "check Studio status", "install Studio Hub", "setup Studio Hub service", "open Studio with Hub", "start/stop game", "use MCP tools", or mentions Roblox Studio remote execution, Studio Hub API, Hub plugins, or Lua code testing.
version: 2.0.0
---

# Roblox Studio Hub

A tool for managing multiple Roblox Studio instances and executing Lua code remotely via WebSocket, CLI, and MCP.

## Architecture

```
┌─────────────────┐     WebSocket (ws://localhost:35888)     ┌─────────────────┐
│  Roblox Studio  │ ◄──────────────────────────────────────► │   Studio Hub    │
│  (Plugin + RT)  │                                          │    (Server)     │
└─────────────────┘                                          └────────┬────────┘
                                                                      │
                                                    ┌─────────────────┼─────────────────┐
                                                    │                 │                 │
                                               ┌────▼────┐     ┌─────▼─────┐     ┌─────▼─────┐
                                               │   CLI   │     │  MCP API  │     │  Web UI   │
                                               │ hub ... │     │  (stdio)  │     │ :35888/   │
                                               └─────────┘     └───────────┘     └───────────┘
```

- **Studio Plugin**: 持久 WebSocket 连接（跨 Play/Stop 不断），UI shell
- **Runtime**: 插件框架，加载到 `ReplicatedStorage.__HubRuntime__`
- **Hub Server**: HTTP + WebSocket 服务器，端口 35888
- **MCP Server**: stdio 模式，将 Hub 插件的 tools 暴露给 Claude Code

## Quick Start

### 1. Install Hub

```bash
npm config set @white-dragon-tools:registry https://npm.pkg.github.com
npm install -g @white-dragon-tools/roblox-studio-hub
```

### 2. Register as Service

```bash
# macOS/Linux: sudo, Windows: Run as Administrator
roblox-studio-hub install
roblox-studio-hub start
```

### 3. Install Studio Plugin

```bash
roblox-studio-hub install-plugin
```

### 4. Open Studio with Hub

```bash
roblox-studio-hub open MyGame.rbxl
```

This injects the Runtime (with plugins) into the .rbxl file and opens Roblox Studio.

### 5. Verify Connection

```bash
roblox-studio-hub status
roblox-studio-hub list
```

## CLI Commands Reference

### Service Management

| Command | Description |
|---------|-------------|
| `roblox-studio-hub serve` | 前台启动服务器（调试用） |
| `roblox-studio-hub install` | 注册为系统服务（开机自启） |
| `roblox-studio-hub uninstall` | 卸载系统服务 |
| `roblox-studio-hub start` | 启动系统服务 |
| `roblox-studio-hub stop` | 停止系统服务 |
| `roblox-studio-hub status` | 查看服务状态 |
| `roblox-studio-hub update` | 更新到最新版本 |

### Studio Operations

| Command | Description |
|---------|-------------|
| `roblox-studio-hub open <place.rbxl> [--plugin-dir <dir>] [--port N]` | 注入 Runtime 并打开 Studio |
| `roblox-studio-hub run <place.rbxl> <method> [paramsJSON]` | 一次性模式：打开→调用→输出→退出 |
| `roblox-studio-hub list` | 列出所有连接的 Studio |
| `roblox-studio-hub info <studioId>` | 查看 Studio 详情 |
| `roblox-studio-hub logs <studioId> [-n limit]` | 查看 Studio 日志 |

### Code Execution

```bash
# 执行 Lua 文件
roblox-studio-hub exec <studioId> <file.lua> [-m eval|run|play]

# 内联执行 Lua 代码
roblox-studio-hub exec <studioId> -c "return 1+1"
```

### Plugin Management

| Command | Description |
|---------|-------------|
| `roblox-studio-hub plugin install <name\|owner/repo>` | 安装插件 |
| `roblox-studio-hub plugin uninstall <name>` | 卸载插件 |
| `roblox-studio-hub plugin list` | 列出已安装插件 |
| `roblox-studio-hub plugin search [query]` | 搜索 marketplace 插件 |
| `roblox-studio-hub plugin update [name]` | 更新插件 |

### Marketplace Management

| Command | Description |
|---------|-------------|
| `roblox-studio-hub marketplace add <owner/repo>` | 添加插件市场 |
| `roblox-studio-hub marketplace remove <owner/repo>` | 移除插件市场 |
| `roblox-studio-hub marketplace list` | 列出已添加市场 |

### MCP Server

```bash
roblox-studio-hub mcp    # 启动 MCP Server（stdio 模式）
```

## MCP Tools

安装对应 Hub 插件后，以下 MCP tools 可被 Claude Code 使用：

| Tool | Description | Plugin |
|------|-------------|--------|
| `execute(code, mode?, timeout?)` | 在 Studio 中执行 Lua 代码 | execute |
| `getStudioInfo()` | 获取 Studio 环境信息 | get-studio-info |
| `startGame(mode?)` | 启动游戏（F5） | game-control |
| `stopGame()` | 停止游戏（Shift+F5） | game-control |

每个 tool 都有可选的 `_studioId` 参数，多 Studio 时需指定。

## Execution Modes

| Mode | Method | Use Case | Limitations |
|------|--------|----------|-------------|
| `eval` | `loadstring` | 快速脚本、REPL 风格 | Play 模式下不可用 |
| `run` | `StudioTestService:ExecuteRunModeAsync` | 服务端逻辑测试 | 需要 StudioTestService |
| `play` | `StudioTestService:ExecutePlayModeAsync` | 完整客户端+服务端测试 | 需要 StudioTestService |

## Studio ID Format

- Cloud place: `place:{placeId}` (e.g., `place:123456`)
- Local file: `local:{placeName}` (e.g., `local:MyGame`)
- Custom path: `path:{localPath}` (e.g., `path:/Users/dev/MyGame`)

## WebSocket Protocol

Studio Plugin 通过 WebSocket 与 Hub 保持持久连接：

- **连接**: `ws://localhost:35888`（或 Runtime attribute 指定的端口）
- **生命周期**: Edit context Plugin 跨 Play/Stop 存活，连接不断
- **心跳**: Hub 发 ping → Studio 回 pong，35s 无心跳断开
- **Play 安全**: Play 模式下 pserv 副本被 `RunService:IsRunning()` 阻止连接

## Common Workflows

### Execute Lua in Studio

```bash
roblox-studio-hub list                                    # 找到 studioId
roblox-studio-hub exec place:123456 -c "return workspace:GetChildren()"
```

### Open and Test

```bash
roblox-studio-hub open MyGame.rbxl                        # 注入+打开
roblox-studio-hub list                                    # 等待连接
roblox-studio-hub exec local:MyGame script.lua -m run     # 执行测试
```

### Plugin Development

```bash
roblox-studio-hub open game.rbxl --plugin-dir ./my-plugins  # 加载本地插件
```

## Additional Resources

- **`references/api-reference.md`** — HTTP API 完整规范
- **`references/lua-patterns.md`** — 常用 Lua 代码模式

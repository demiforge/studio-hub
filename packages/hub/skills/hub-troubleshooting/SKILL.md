---
name: hub-troubleshooting
description: This skill should be used when the user reports "Studio not connecting", "Hub service not running", "no studios listed", "execution timeout", "Plugin not loaded", "WebSocket connection failed", "loadstring not available", "modal dialog blocking", "command not found", "inject failed", "rojo build error", or any Roblox Studio Hub connection, setup, or execution issue.
version: 1.0.0
---

# Hub Troubleshooting

Diagnostic steps and solutions for common Roblox Studio Hub issues.

## Quick Diagnosis Flow

```
问题 → 1. Hub 服务在运行吗？
         ├─ No → roblox-studio-hub start
         └─ Yes → 2. Studio 连接了吗？
                   ├─ No → 3. Studio Plugin 安装了吗？
                   │        ├─ No → roblox-studio-hub install-plugin
                   │        └─ Yes → 4. Runtime 注入了吗？
                   │                 ├─ No → roblox-studio-hub open <place.rbxl>
                   │                 └─ Yes → 检查 WS 连接 / 防火墙 / 端口
                   └─ Yes → 5. 具体错误是什么？→ 查下表
```

## Issue: Hub Service Not Running

**症状**: `roblox-studio-hub status` 显示服务未运行

**解决**:
```bash
# 方式 1: 系统服务
roblox-studio-hub install   # 首次注册（需 sudo/Administrator）
roblox-studio-hub start     # 启动服务

# 方式 2: 前台运行（调试用）
roblox-studio-hub serve
```

**注意**: `install` 命令在 macOS/Linux 需要 `sudo`，Windows 需要管理员权限。

## Issue: No Studios Connected

**症状**: `roblox-studio-hub list` 返回空列表

**排查步骤**:

1. **Studio 是否打开？** — 必须通过 `roblox-studio-hub open <place.rbxl>` 打开，而非直接双击
2. **Runtime 是否注入？** — 检查 Studio 中 `ReplicatedStorage` 下是否有 `__HubRuntime__`
3. **Studio Plugin 是否安装？** — 运行 `roblox-studio-hub install-plugin`
4. **端口是否正确？** — 默认 35888，检查 `STUDIO_HUB_PORT` 环境变量
5. **防火墙？** — 确保端口未被阻止

## Issue: Execution Timeout

**症状**: 代码执行后长时间无响应

**原因和解决**:

| 原因 | 解决 |
|------|------|
| 代码包含无限循环 | 检查循环退出条件 |
| `task.wait()` 超过 timeout | 增加 `--timeout` 参数 |
| 使用了需要 Player 的 API | 改用 `play` 模式 |
| Studio 未响应 | 检查 Studio 是否卡死 |

## Issue: loadstring Not Available

**症状**: `eval` 模式报错 "loadstring is not available"

**原因**: Studio 处于 Play 模式时，`loadstring` 被安全策略禁用。

**解决**:
- 使用 `run` 或 `play` 模式代替 `eval`
- 或先停止游戏（`stopGame` 或 Shift+F5），再用 `eval` 模式

## Issue: Play Mode Restrictions

**症状**: Play 模式下某些操作失败

**限制**:
- `loadstring()` 不可用（安全限制）
- Studio Plugin 的 pserv 副本被阻止连接（设计如此）
- Edit Workspace 和 Play Workspace 是独立的 DataModel

**解决**: 大部分场景用 `eval`（Edit 模式下）即可满足。只有需要真正运行游戏逻辑时才用 `run`/`play`。

## Issue: Inject Runtime Failed

**症状**: `roblox-studio-hub open` 报注入失败

**排查**:

1. **Rojo 是否安装？** — Runtime 注入需要 `rojo build`
   ```bash
   rojo --version    # 检查安装
   ```
2. **Lune 是否安装？** — 注入脚本需要 `lune`
   ```bash
   lune --version
   ```
3. **place 文件是否被占用？** — 关闭正在编辑该文件的 Studio 实例
4. **路径是否有空格？** — 使用引号包裹路径

## Issue: WebSocket Connection Drops

**症状**: Studio 频繁断连重连

**排查**:
- **心跳超时**: Hub 35s 无 pong 则断开。检查 Studio 是否卡顿
- **Play/Stop 循环**: 正常行为，Edit Plugin 连接应保持不断
- **网络问题**: WebSocket 连接是 localhost，应无网络问题

**验证连接稳定性**:
```bash
roblox-studio-hub info <studioId>    # 检查 connectedAt 是否稳定
```

## Issue: Modal Dialog Blocking Studio

**症状**: Studio 打开后被弹窗阻塞，无法操作

**解决**:
```bash
# 使用 rspo 关闭弹窗
npx rspo modal <place_path> --close
```

常见弹窗：迁移提示、更新对话框、Auto-Recovery 对话框。

## Issue: Plugin Not Loaded

**症状**: 安装了 Hub 插件但 MCP tools 列表为空

**排查**:
1. 检查插件是否安装：`roblox-studio-hub plugin list`
2. 检查 `~/.roblox-studio-hub/plugins/` 目录下是否有插件文件夹
3. 每个插件需要 `plugin.json` 包含 `tools[]` 字段
4. MCP Server 需要重启才能发现新插件

## Issue: MCP Server Not Working

**症状**: Claude Code 中 Hub 的 MCP tools 不可用

**排查**:
1. Hub 服务是否运行：`roblox-studio-hub status`
2. 插件是否安装：`roblox-studio-hub plugin list`
3. MCP 是否可启动：`roblox-studio-hub mcp`（应输出 tool 数量到 stderr）
4. Claude Code 配置是否正确（需要 `.claude-plugin/plugin.json` 的 `mcp` 字段）

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `STUDIO_HUB_PORT` | `35888` | Hub 服务端口 |

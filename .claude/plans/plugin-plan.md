# Claude Code 插件 & 市场实现计划

## 目标

增强 `packages/hub/` 的 Claude Code 插件，新增 commands、skills、agents，并将本仓库配置为 Claude Code 插件市场（用户可通过 `claude plugin add white-dragon-tools/roblox-studio-hub` 安装）。

## 文件清单

### 1. 增强 plugin.json

**文件**: `packages/hub/.claude-plugin/plugin.json`
- 添加 `commands`、`agents`、`skills` 路径声明
- 保持现有 MCP 配置不变

### 2. 新增 Commands（3 个）

**`packages/hub/commands/hub-setup.md`** — `/hub-setup`
- 引导式安装向导：检查 npm、安装 Hub、安装 Studio Plugin、注册服务、验证连接
- 覆盖 macOS/Windows 差异（sudo vs Administrator）

**`packages/hub/commands/hub-open.md`** — `/hub-open`
- 打开 Studio 并确保连接：注入 Runtime → rspo open → 等待 WS 连接
- 处理常见问题（modal 弹窗、连接超时）

**`packages/hub/commands/hub-plugin-create.md`** — `/hub-plugin-create`
- 引导式创建 Hub 插件：生成 plugin.json + default.project.json + src/init.lua 脚手架
- 包含 Runtime API 示例代码

### 3. 新增 Skills（3 个）

**`packages/hub/skills/hub-troubleshooting/SKILL.md`**
- 触发词：连接失败、Plugin 未加载、Studio 弹窗阻塞、超时
- 包含诊断步骤和解决方案表

**`packages/hub/skills/lua-execution-guide/SKILL.md`**
- 触发词：eval/run/play 模式选择、Lua 执行错误
- 三种模式对比、限制说明（Play 模式禁用 loadstring）、错误处理模式

**`packages/hub/skills/hub-plugin-dev/SKILL.md`** + `references/runtime-api.md`
- 触发词：创建 Hub 插件、Runtime API
- Runtime API 完整参考（registerHandler、call、notify 等）
- plugin.json 规范、x-file 用法、MCP tool 描述符

### 4. 新增 Agent（1 个）

**`packages/hub/agents/hub-plugin-builder.md`**
- 专门编写 Hub Lua 插件代码的 subagent
- 了解 Runtime API 约束、plugin.json 格式、Rojo 项目结构

### 5. 更新现有 Skill

**`packages/hub/skills/roblox-studio-hub/SKILL.md`**
- 更新架构图（HTTP→WebSocket）
- 补充 `hub open`、`hub run`、`plugin`、`marketplace` 命令
- 添加 MCP tools 说明（execute、getStudioInfo、startGame、stopGame）

## 实现顺序

1. 更新 `plugin.json`（元数据 + 路径声明）
2. 更新现有 `SKILL.md`（修正过时内容）
3. 写 3 个新 skills
4. 写 3 个新 commands
5. 写 1 个 agent
6. 验证文件结构完整性

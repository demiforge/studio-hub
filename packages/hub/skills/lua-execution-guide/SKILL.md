---
name: lua-execution-guide
description: This skill should be used when the user asks about "eval vs run vs play mode", "which execution mode to use", "Lua execution error in Studio", "loadstring not working", "StudioTestService", "code execution patterns", "how to run Lua in Studio", or needs guidance on writing Lua code for execution via Hub, handling execution errors, or choosing between execution modes.
version: 1.0.0
---

# Lua Execution Guide

Guide for executing Lua code in Roblox Studio via Hub, including mode selection, error handling, and common patterns.

## Execution Mode Decision Tree

```
需要做什么？
├─ 快速查询/计算/检查 Workspace → eval（默认）
├─ 需要创建/修改 Instance → eval
├─ 需要服务端逻辑（DataStore, RemoteEvent）→ run
├─ 需要完整游戏环境（Server + Client）→ play
└─ 当前 Studio 在 Play 模式中 → run 或 play（eval 不可用）
```

## Mode Comparison

| Feature | eval | run | play |
|---------|------|-----|------|
| **实现** | `loadstring(code)()` | `StudioTestService:ExecuteRunModeAsync` | `StudioTestService:ExecutePlayModeAsync` |
| **速度** | 最快（毫秒级） | 中等（秒级） | 最慢（数秒） |
| **环境** | Edit DataModel | Server-only 环境 | Server + Client |
| **Player** | 无 | 无 | 有（模拟玩家） |
| **loadstring** | 可用 | 可用 | 不可用（安全限制） |
| **DataStore** | 不可用 | 可用 | 可用 |
| **RemoteEvent** | 仅定义 | Server 端 | 双端 |
| **Play 模式下可用** | 不可用 | 可用 | 可用 |

## eval 模式（默认，推荐）

90% 的场景使用 `eval` 即可：

```lua
-- 查询 Workspace 结构
local children = {}
for _, child in ipairs(workspace:GetChildren()) do
    table.insert(children, { name = child.Name, class = child.ClassName })
end
return children
```

```lua
-- 创建 Instance
local part = Instance.new("Part")
part.Name = "TestPart"
part.Position = Vector3.new(0, 10, 0)
part.Anchored = true
part.Parent = workspace
return part:GetFullName()
```

```lua
-- 获取 Service 信息
local RunService = game:GetService("RunService")
return {
    isStudio = RunService:IsStudio(),
    isRunning = RunService:IsRunning(),
    isEdit = RunService:IsEdit()
}
```

**限制**:
- Play 模式下不可用（`loadstring` 被禁用）
- 无法访问 DataStore（需要运行环境）
- 无 Player 对象

## run 模式

服务端逻辑测试，代码被包装为 Server Script 并通过 `StudioTestService` 执行：

```lua
-- DataStore 操作
local DataStoreService = game:GetService("DataStoreService")
local store = DataStoreService:GetDataStore("PlayerData")

local success, data = pcall(function()
    return store:GetAsync("test-key")
end)

return { success = success, data = data }
```

## play 模式

完整的客户端+服务端环境，包含模拟玩家：

```lua
-- 等待玩家加入
local Players = game:GetService("Players")
local player = Players.PlayerAdded:Wait()
return { name = player.Name, userId = player.UserId }
```

## Error Handling Patterns

### Basic pcall

```lua
local success, result = pcall(function()
    return workspace.NonExistent.Value
end)
return { success = success, error = not success and tostring(result) or nil }
```

### Multi-step with Diagnostics

```lua
local steps = {}
local function step(name, fn)
    local ok, result = pcall(fn)
    table.insert(steps, { name = name, ok = ok, result = ok and result or tostring(result) })
    return ok, result
end

step("get service", function() return game:GetService("Players") end)
step("check workspace", function() return #workspace:GetChildren() end)

return steps
```

## Return Value Serialization

Hub 使用 `HttpService:JSONEncode` 序列化返回值。以下类型可正常返回：

| Type | Supported | Notes |
|------|-----------|-------|
| `nil` | Yes | 返回 null |
| `boolean` | Yes | |
| `number` | Yes | |
| `string` | Yes | |
| `table` | Yes | 数组或字典 |
| `Instance` | No | 自动 `tostring()` 转换 |
| `Vector3` | No | 需手动转换为 table |
| `CFrame` | No | 需手动转换 |

**处理不可序列化的值**:

```lua
local part = workspace:FindFirstChild("SpawnLocation")
if part then
    return {
        name = part.Name,
        position = { part.Position.X, part.Position.Y, part.Position.Z },
        size = { part.Size.X, part.Size.Y, part.Size.Z }
    }
end
```

## Common Mistakes

### 1. Forgetting return

```lua
-- WRONG: 结果不会返回
print(1 + 1)

-- CORRECT: 使用 return
return 1 + 1
```

### 2. Returning Instance directly

```lua
-- WRONG: Instance 不可 JSON 序列化
return workspace:GetChildren()

-- CORRECT: 转换为 table
local result = {}
for _, child in ipairs(workspace:GetChildren()) do
    table.insert(result, { name = child.Name, class = child.ClassName })
end
return result
```

### 3. Using eval in Play mode

```lua
-- eval 模式下 Play 中会失败
-- 改用 run 或 play 模式，或先 stopGame
```

### 4. Infinite wait without timeout

```lua
-- WRONG: 可能永远等待
local part = workspace:WaitForChild("SomePart")

-- CORRECT: 设置超时
local part = workspace:WaitForChild("SomePart", 5)
if not part then
    return { error = "Part not found within 5 seconds" }
end
```

## CLI Examples

```bash
# 快速执行内联代码
roblox-studio-hub exec local:MyGame -c "return #workspace:GetChildren()"

# 执行文件（eval 模式）
roblox-studio-hub exec place:123456 script.lua

# 服务端测试
roblox-studio-hub exec local:MyGame test.lua -m run

# 完整游戏测试
roblox-studio-hub exec place:123456 test.lua -m play
```

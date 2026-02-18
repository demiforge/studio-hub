---
name: hub-plugin-create
description: Scaffold a new Roblox Studio Hub plugin with plugin.json, Rojo config, and Lua entry point
allowed-tools: ["Write", "Bash", "Read", "AskUserQuestion"]
---

# Create a Hub Plugin

Interactively scaffold a new Roblox Studio Hub plugin.

## Steps

### 1. Gather Information

Ask the user for:
- **Plugin name** (kebab-case, e.g., `scene-inspector`)
- **Description** (what the plugin does)
- **Tool names** (what MCP tools it exposes, e.g., `inspectScene`, `findObjects`)
- **Dependencies** (other Hub plugins it depends on, if any)

### 2. Choose Location

Ask the user where to create the plugin:
- **Option A**: In the current project (`./.roblox-studio-hub/plugins/<name>/`)
- **Option B**: As a standalone directory (`./<name>/`)
- **Option C**: In the global plugins directory (`~/.roblox-studio-hub/plugins/<name>/`)

### 3. Create plugin.json

```json
{
  "name": "<name>",
  "version": "0.1.0",
  "description": "<description>",
  "author": "<author>",
  "entry": "src/init.lua",
  "license": "MIT",
  "keywords": [],
  "tools": [
    {
      "name": "<toolName>",
      "description": "<tool description>",
      "inputSchema": {
        "type": "object",
        "properties": {
          "param1": {
            "type": "string",
            "description": "Parameter description"
          }
        },
        "required": ["param1"]
      }
    }
  ]
}
```

### 4. Create default.project.json

```json
{
  "name": "<name>",
  "tree": {
    "$className": "ModuleScript",
    "$path": "src"
  }
}
```

### 5. Create src/init.lua

Generate the Lua entry point based on the tools defined:

```lua
--!strict
--[[
    <Name> Plugin
    <Description>
]]

return function(runtime)
    runtime:registerHandler({
        name = "<toolName>",
        description = "<tool description>",
        inputSchema = {
            type = "object",
            properties = {
                param1 = { type = "string", description = "Parameter description" },
            },
            required = { "param1" },
        },
        context = "both",
    }, function(params)
        local param1 = params.param1

        -- TODO: Implement your logic here

        return {
            success = true,
            result = param1,
        }
    end)
end
```

If the plugin has dependencies, use the new format:

```lua
return {
    dependencies = { "<dep-name>" },
    init = function(runtime)
        -- Register handlers here
    end,
}
```

### 6. Verify Structure

Check that all files were created:

```
<name>/
├── plugin.json
├── default.project.json
└── src/
    └── init.lua
```

### 7. Test Locally

Tell the user how to test:

```bash
# Load with the plugin
roblox-studio-hub open game.rbxl --plugin-dir ./<name>

# Or if placed in project plugins
roblox-studio-hub open game.rbxl
```

### 8. Report

```
Plugin Created: <name>

  Location:  ./<name>/
  Tools:     <toolName1>, <toolName2>
  Entry:     src/init.lua

  Test with:
    roblox-studio-hub open game.rbxl --plugin-dir ./<name>
```

## Important Notes

- `plugin.json` 的 `tools[]` 用于 MCP 静态发现（无需 Studio 运行）
- `src/init.lua` 的 `registerHandler` 用于 Runtime 运行时注册（Studio 内）
- 两者的 `name` 和 `inputSchema` 必须一致
- `context` 字段控制 handler 在 Edit/Play 模式下的可用性

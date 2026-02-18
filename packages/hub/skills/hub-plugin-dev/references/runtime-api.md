# Runtime API Reference

Complete API reference for the Roblox Studio Hub Runtime framework.

Source: `packages/runtime/src/init.lua`

## Runtime Object

The Runtime object is passed to every plugin's `init` function. All methods are called with `:` syntax.

---

## registerHandler(descriptor, handler)

Register a command handler that can be invoked via Hub.

**Parameters:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `descriptor.name` | string | Yes | Unique method name |
| `descriptor.description` | string | Yes | Human-readable description |
| `descriptor.inputSchema` | table | Yes | JSON Schema for parameters |
| `descriptor.context` | string | No | `"edit"` \| `"play"` \| `"both"` (default: `"both"`) |
| `handler` | function | Yes | `(params: table) -> any` |

**Example:**

```lua
runtime:registerHandler({
    name = "countParts",
    description = "Count all Parts in workspace",
    inputSchema = {
        type = "object",
        properties = {
            recursive = { type = "boolean", description = "Search descendants" }
        }
    },
    context = "edit",
}, function(params)
    local count = 0
    local source = params.recursive and workspace:GetDescendants() or workspace:GetChildren()
    for _, obj in source do
        if obj:IsA("BasePart") then count += 1 end
    end
    return { count = count }
end)
```

---

## call(method, params?)

Call another plugin's registered handler. Throws on error.

**Parameters:**
- `method` (string): The handler name to call
- `params` (table, optional): Parameters to pass

**Returns:** The handler's return value

**Throws:** Error if method not found or handler errors

```lua
local result = runtime:call("execute", { code = "return 1+1", mode = "eval" })
```

---

## executeHandler(method, params)

Execute a handler with pcall protection. Used internally by Hub.

**Parameters:**
- `method` (string): The handler name
- `params` (table): Parameters to pass

**Returns:** `(boolean, any)` — success flag and result/error

```lua
local ok, result = runtime:executeHandler("myTool", { param1 = "value" })
if not ok then
    warn("Handler failed:", result)
end
```

---

## getAvailableMethods()

Get all registered method descriptors.

**Returns:** Array of `{ name, description, inputSchema, context }`

```lua
local methods = runtime:getAvailableMethods()
for _, m in methods do
    print(m.name, m.context)
end
```

---

## registerNotification(event, setupFn)

Register a notification event that can be subscribed to by clients.

**Parameters:**
- `event` (string): Unique event name
- `setupFn` (function): `(runtime) -> cleanupFn` — called when first subscriber subscribes

The setup function should:
1. Set up the event listener (e.g., connect to a Roblox signal)
2. Use `runtime:notify(event, data)` to emit notifications
3. Return a cleanup function that disconnects the listener

```lua
runtime:registerNotification("childAdded", function(rt)
    local conn = workspace.ChildAdded:Connect(function(child)
        rt:notify("childAdded", {
            name = child.Name,
            class = child.ClassName
        })
    end)
    return function() conn:Disconnect() end
end)
```

---

## notify(event, data)

Emit a notification to all subscribers. Only works if a notify sink is set (Plugin wires this to WebSocket).

**Parameters:**
- `event` (string): The event name
- `data` (any): Data to send (must be JSON-serializable)

---

## activateNotification(event) / deactivateNotification(event)

Called by Hub when clients subscribe/unsubscribe. Not typically called by plugins directly.

---

## setNotifySink(sink)

Set the function used to send notifications. Called by Studio Plugin to wire to WebSocket.

**Parameters:**
- `sink` (function): `(event: string, data: any) -> ()`

---

## getRegisteredNotifications()

Get all registered notification event names.

**Returns:** Array of event name strings

---

## loadPlugins()

Load all plugins from `builtins/` and `plugins/` folders. Called once during initialization.

---

## detectGameState()

Detect whether Studio is in edit or play mode.

**Returns:** `"edit"` or `"play"`

```lua
local state = runtime:detectGameState()
if state == "play" then
    -- Play mode specific logic
end
```

---

## getStudioInfo()

Get current Studio environment information.

**Returns:** Table with:
- `placeId` (number)
- `placeName` (string)
- `creatorName` (string?)
- `creatorType` (string?)
- `gameId` (number)
- `userId` (number)
- `localPath` (string?) — only for unsaved local files

---

## Properties

| Property | Type | Description |
|----------|------|-------------|
| `debugMode` | boolean | Enable debug logging (default: false) |

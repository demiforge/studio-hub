---
name: hub-open
description: Open a Roblox Studio place with Hub runtime injection and ensure connection
allowed-tools: ["Bash", "Read", "Glob"]
---

# Open Studio with Hub

Open a Roblox Studio place file with Hub Runtime injection and wait for WebSocket connection.

## Steps

### 1. Find the Place File

If the user didn't specify a path, search for .rbxl files in the current directory:

```bash
find . -maxdepth 3 -name "*.rbxl" -type f 2>/dev/null
```

If multiple found, ask the user which one to open.

### 2. Check Hub Service

```bash
roblox-studio-hub status
```

If not running:
```bash
roblox-studio-hub start
```

If start fails (service not registered):
```bash
# Fallback: run in background
roblox-studio-hub serve &
```

### 3. Open with Injection

```bash
roblox-studio-hub open <place_path>
```

This command:
1. Runs `rojo build` to compile Runtime and plugins into .rbxm
2. Runs `lune` to inject into the .rbxl file
3. Opens Roblox Studio via physical automation (rspo)

If there are local plugins to include:
```bash
roblox-studio-hub open <place_path> --plugin-dir ./local-plugins
```

### 4. Wait for Connection

After Studio opens, wait for it to connect:

```bash
# Poll until Studio appears in the list (retry every 5 seconds, max 60 seconds)
roblox-studio-hub list
```

The Studio Plugin will:
1. Connect via WebSocket to Hub
2. Load Runtime from `ReplicatedStorage.__HubRuntime__`
3. Send `hello` message with available methods

### 5. Handle Common Issues

**Modal Dialog Blocking:**

If Studio opened but no connection after 30 seconds, a modal dialog may be blocking.

```bash
npx rspo modal <place_path> --close
```

**Studio Crashed:**

Check if Studio process is still running:
```bash
npx rspo status <place_path>
```

### 6. Report Connection

Once connected:
```bash
roblox-studio-hub list
roblox-studio-hub info <studioId>
```

Report to user:
```
Studio Connected

  ID:       local:MyGame
  Place:    MyGame
  Methods:  execute, getStudioInfo, startGame, stopGame
  Status:   Edit mode
```

## With Custom Port

```bash
roblox-studio-hub open game.rbxl --port 35889
```

Use when running multiple Hub instances or avoiding port conflicts.

---
name: hub-setup
description: Guided setup wizard for installing and configuring Roblox Studio Hub
allowed-tools: ["Bash", "Read"]
---

# Setup Roblox Studio Hub

Interactive setup wizard to install and configure Roblox Studio Hub from scratch.

## Prerequisites Check

### 1. Check Node.js

```bash
node --version
```

If not installed, inform the user to install Node.js 18+ from https://nodejs.org.

### 2. Check npm Registry

```bash
npm config get @white-dragon-tools:registry
```

If not set, configure it:

```bash
npm config set @white-dragon-tools:registry https://npm.pkg.github.com
```

### 3. Check Rojo

```bash
rojo --version
```

If not installed, inform the user to install Rojo via aftman or foreman.

### 4. Check Lune

```bash
lune --version
```

If not installed, inform the user to install Lune via aftman or cargo.

## Installation

### 5. Install Hub

```bash
npm install -g @white-dragon-tools/roblox-studio-hub
```

Verify:

```bash
roblox-studio-hub --help
```

### 6. Install Default Plugins

```bash
roblox-studio-hub plugin install execute
roblox-studio-hub plugin install get-studio-info
roblox-studio-hub plugin install game-control
```

### 7. Install Studio Plugin

```bash
roblox-studio-hub install-plugin
```

This copies the Studio Plugin (.rbxm) to Roblox Studio's plugin directory.

### 8. Register as System Service

**macOS/Linux** (requires sudo):
```bash
sudo roblox-studio-hub install
roblox-studio-hub start
```

**Windows** (requires Administrator):
```bash
roblox-studio-hub install
roblox-studio-hub start
```

### 9. Verify Setup

```bash
roblox-studio-hub status
```

Expected output: service running on port 35888.

## Quick Test

### 10. Open a Studio Place

```bash
roblox-studio-hub open /path/to/game.rbxl
```

Wait for Studio to open and connect.

### 11. Verify Connection

```bash
roblox-studio-hub list
```

Should show the connected Studio instance.

### 12. Test Execution

```bash
roblox-studio-hub exec <studioId> -c "return 'Hello from Hub!'"
```

## Report Results

Format the setup results for the user:

**All Checks Passed:**
```
Setup Complete

  Node.js:        v20.x.x
  Rojo:           v7.x.x
  Lune:           v0.x.x
  Hub:            v0.x.x
  Service:        Running on :35888
  Studio Plugin:  Installed
  Plugins:        execute, get-studio-info, game-control
```

**Issues Found:**
```
Setup Issues

  Missing: Rojo (install via aftman)
  Missing: Lune (install via aftman)
  Service: Not running (run: sudo roblox-studio-hub install && roblox-studio-hub start)
```

---
name: hub-setup
description: Guided setup wizard for installing and configuring Studio Hub
allowed-tools: ["Bash", "Read"]
---

# Setup Studio Hub

Interactive setup wizard to install and configure Studio Hub from scratch.

## Prerequisites Check

### 1. Check Node.js

```bash
node --version
```

If not installed, inform the user to install Node.js 18+ from https://nodejs.org.

### 2. Check npm Registry

```bash
npm config get @demiforge:registry
```

If not set, configure it:

```bash
npm config set @demiforge:registry https://npm.pkg.github.com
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
npm install -g @demiforge/studio-hub
```

Verify:

```bash
studio-hub --help
```

### 6. Install Default Plugins

```bash
studio-hub plugin install execute
studio-hub plugin install get-studio-info
studio-hub plugin install game-control
```

### 7. Install Studio Plugin

```bash
studio-hub install-plugin
```

This copies the Studio Plugin (.rbxm) to Roblox Studio's plugin directory.

### 8. Register as System Service

**macOS/Linux** (requires sudo):
```bash
sudo studio-hub install
studio-hub start
```

**Windows** (requires Administrator):
```bash
studio-hub install
studio-hub start
```

### 9. Verify Setup

```bash
studio-hub status
```

Expected output: service running on port 35888.

## Quick Test

### 10. Open a Studio Place

```bash
studio-hub open /path/to/game.rbxl
```

Wait for Studio to open and connect.

### 11. Verify Connection

```bash
studio-hub list
```

Should show the connected Studio instance.

### 12. Test Execution

```bash
studio-hub exec <studioId> -c "return 'Hello from Hub!'"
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
  Service: Not running (run: sudo studio-hub install && studio-hub start)
```

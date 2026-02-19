import path from "path";
import fs from "fs";
import { getPluginsDir } from "./hubPaths.js";
import type { PluginManifest, PluginToolDef } from "./pluginTypes.js";

// Re-export for backward compat
export type PluginTool = PluginToolDef;
export type { PluginManifest };

/**
 * 读取单个插件的 plugin.json
 */
function readPluginManifest(pluginDir: string): PluginManifest | null {
  const manifestPath = path.join(
    pluginDir,
    ".studio-hub-plugin",
    "plugin.json",
  );
  if (!fs.existsSync(manifestPath)) return null;

  try {
    const raw = fs.readFileSync(manifestPath, "utf-8");
    return JSON.parse(raw) as PluginManifest;
  } catch {
    console.warn(`[PluginDiscovery] 无法读取 plugin.json: ${manifestPath}`);
    return null;
  }
}

/**
 * 扫描指定目录下的插件，将 manifest 收集到 manifestMap（按 pluginName 去重，后者覆盖前者）
 */
function scanPluginsDirToManifestMap(
  pluginsDir: string,
  manifestMap: Map<string, PluginManifest>,
): void {
  if (!fs.existsSync(pluginsDir)) return;

  const entries = fs.readdirSync(pluginsDir, { withFileTypes: true });
  for (const entry of entries) {
    const pluginDir = path.join(pluginsDir, entry.name);
    if (
      !entry.isDirectory() &&
      !(entry.isSymbolicLink() && fs.statSync(pluginDir).isDirectory())
    )
      continue;

    const manifest = readPluginManifest(pluginDir);
    if (manifest) {
      manifestMap.set(manifest.name, manifest);
    }
  }
}

/**
 * 从 startDir 向上查找 .studio-hub/ 目录（类似 .git 的查找机制）
 * 找到 .studio-hub/ 即停止（即使其中没有 plugins/ 子目录），不再继续向上。
 * 返回 plugins/ 子目录路径，或 null（未找到 .studio-hub/ 或其中无 plugins/）
 */
export function findProjectPluginsDir(startDir: string): string | null {
  let current = path.resolve(startDir);

  while (true) {
    const studioHubDir = path.join(current, ".studio-hub");
    if (fs.existsSync(studioHubDir)) {
      // 找到 .studio-hub/ 即停止，不再继续向上
      const pluginsDir = path.join(studioHubDir, "plugins");
      return fs.existsSync(pluginsDir) ? pluginsDir : null;
    }

    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

/**
 * 三级插件发现：全局 → 项目级 → CLI
 *
 * 优先级（后者覆盖前者）：
 * 1. 全局（~/.studio-hub/plugins/）
 * 2. 项目级（向上查找 .studio-hub/plugins/）
 * 3. CLI（--plugin-dir 参数）
 */
export interface DiscoveryOptions {
  /** 项目目录（向上查找 .studio-hub/） */
  readonly cwd?: string;
  /** CLI --plugin-dir 额外目录 */
  readonly extraPluginDirs?: readonly string[];
}

/**
 * 三级插件发现，按插件名去重，返回去重后的 PluginManifest 数组
 */
export function discoverPluginManifestsMultiLevel(
  options: DiscoveryOptions = {},
): ReadonlyArray<PluginManifest> {
  const manifestMap = new Map<string, PluginManifest>();

  // 1. 全局（最低优先级）
  scanPluginsDirToManifestMap(getPluginsDir(), manifestMap);

  // 2. 项目级
  const projectPluginsDir = findProjectPluginsDir(options.cwd ?? process.cwd());
  if (projectPluginsDir) {
    scanPluginsDirToManifestMap(projectPluginsDir, manifestMap);
  }

  // 3. CLI（最高优先级）
  for (const dir of options.extraPluginDirs ?? []) {
    scanPluginsDirToManifestMap(dir, manifestMap);
  }

  return [...manifestMap.values()];
}

export function discoverPluginToolsMultiLevel(
  options: DiscoveryOptions = {},
): ReadonlyArray<PluginToolDef> {
  const manifests = discoverPluginManifestsMultiLevel(options);
  const tools: PluginToolDef[] = [];
  for (const manifest of manifests) {
    if (manifest.tools) {
      tools.push(...manifest.tools);
    }
  }
  return tools;
}

/**
 * 发现所有已安装插件并收集 tool 描述符（单级，向后兼容）
 * @deprecated 请使用 discoverPluginToolsMultiLevel() 替代
 */
export function discoverPluginTools(): ReadonlyArray<PluginTool> {
  const manifestMap = new Map<string, PluginManifest>();
  scanPluginsDirToManifestMap(getPluginsDir(), manifestMap);
  const tools: PluginToolDef[] = [];
  for (const manifest of manifestMap.values()) {
    if (manifest.tools) {
      tools.push(...manifest.tools);
    }
  }
  return tools;
}

/**
 * 发现全局已安装插件的 manifest（单级）
 */
export function discoverGlobalPlugins(): ReadonlyArray<PluginManifest> {
  const pluginsDir = getPluginsDir();
  if (!fs.existsSync(pluginsDir)) return [];

  const manifestMap = new Map<string, PluginManifest>();
  scanPluginsDirToManifestMap(pluginsDir, manifestMap);
  return [...manifestMap.values()];
}

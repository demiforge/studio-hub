import { execFile } from "child_process";
import { promisify } from "util";
import type { StudioInstance } from "../types.js";
import type { PluginManifest } from "./pluginTypes.js";

const execFileAsync = promisify(execFile);

/**
 * Hub-side 方法执行结果
 */
export interface HubMethodResult {
  readonly success: boolean;
  readonly result?: unknown;
  readonly error?: string;
}

/**
 * Hub-side 方法信息（从 plugin.json hubSide: true 动态发现）
 */
export interface HubMethodInfo {
  readonly context: "edit" | "play" | "both";
  readonly pluginName: string;
}

/**
 * 从已发现的插件 manifests 中构建 Hub 侧方法集合
 * 只收集 hubSide: true 的插件中声明的 tools
 */
export function buildHubMethodMap(
  manifests: ReadonlyArray<PluginManifest>,
): ReadonlyMap<string, HubMethodInfo> {
  const map = new Map<string, HubMethodInfo>();
  for (const manifest of manifests) {
    if (manifest.hubSide && manifest.tools) {
      for (const tool of manifest.tools) {
        map.set(tool.name, {
          context: tool.context ?? "both",
          pluginName: manifest.name,
        });
      }
    }
  }
  return map;
}

/**
 * 检查方法是否为 Hub-side 方法
 */
export function isHubMethod(
  methodName: string,
  hubMethodMap: ReadonlyMap<string, HubMethodInfo>,
): boolean {
  return hubMethodMap.has(methodName);
}

/**
 * 获取 Hub-side 方法的 context
 */
export function getHubMethodContext(
  methodName: string,
  hubMethodMap: ReadonlyMap<string, HubMethodInfo>,
): "edit" | "play" | "both" {
  return hubMethodMap.get(methodName)?.context ?? "both";
}

/**
 * 执行 Hub-side 方法
 * 通过 rspo CLI 物理操作控制 Studio
 */
export async function executeHubMethod(
  methodName: string,
  params: Record<string, unknown>,
  studio: StudioInstance,
): Promise<HubMethodResult> {
  if (!studio.localPath) {
    return {
      success: false,
      error: "Studio has no localPath, cannot perform physical operations",
    };
  }

  switch (methodName) {
    case "startGame": {
      const mode = typeof params.mode === "string" ? params.mode : "play";
      if (mode === "run") {
        return {
          success: false,
          error:
            'startGame mode "run" (F8) is not yet supported by rspo. Use mode "play" (F5) instead.',
        };
      }
      return rspoGameControl(studio.localPath, "start");
    }
    case "stopGame":
      return rspoGameControl(studio.localPath, "stop");
    default:
      return { success: false, error: `Unknown hub method: ${methodName}` };
  }
}

/**
 * 通过 rspo CLI 控制游戏 start/stop
 */
async function rspoGameControl(
  placePath: string,
  action: "start" | "stop",
): Promise<HubMethodResult> {
  try {
    const { stdout } = await execFileAsync(
      "npx",
      ["rspo", "game", action, placePath],
      { timeout: 90_000 },
    );

    const result = JSON.parse(stdout) as {
      success: boolean;
      message: string;
    };
    return {
      success: result.success,
      result: result.message,
      error: result.success ? undefined : result.message,
    };
  } catch (err) {
    return {
      success: false,
      error: `${action}Game failed: ${(err as Error).message}`,
    };
  }
}

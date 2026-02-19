import type {
  StudioInstance,
  StudioInfo,
  LogEntry,
  GameState,
} from "../types.js";
import type { WebSocket } from "ws";

const MAX_LOGS = 500;

export class StudioManager {
  private studios: Map<string, StudioInstance> = new Map();
  private wsMap: Map<string, WebSocket> = new Map();

  // 通过 placeId 查找（云场景）
  private placeIdIndex: Map<number, string> = new Map();

  // 通过 placeName 查找（本地文件）
  private placeNameIndex: Map<string, string> = new Map();

  // 通过 localPath 查找（本地文件，自定义路径）
  private localPathIndex: Map<string, string> = new Map();

  /**
   * 生成 Studio ID
   */
  private generateId(info: StudioInfo): {
    id: string;
    type: "place" | "local";
  } {
    if (info.placeId > 0) {
      return { id: `place:${info.placeId}`, type: "place" };
    }
    // 本地模式：优先使用 localPath 作为唯一识别符
    if (info.localPath) {
      return { id: `path:${info.localPath}`, type: "local" };
    }
    return { id: `local:${info.placeName}`, type: "local" };
  }

  /**
   * 注册 Studio（HTTP 模式，无 WebSocket）
   */
  register(info: StudioInfo): StudioInstance | null {
    const { id, type } = this.generateId(info);

    const instance: StudioInstance = {
      id,
      type,
      placeId: info.placeId > 0 ? info.placeId : undefined,
      placeName: info.placeName,
      creatorName: info.creatorName,
      creatorType: info.creatorType,
      gameId: info.gameId > 0 ? info.gameId : undefined,
      userId: info.userId > 0 ? info.userId : undefined,
      localPath: info.localPath,
      connectedAt: new Date(),
      lastHeartbeat: Date.now(),
      logs: [],
      methods: info.methods || [],
      gameState: "edit",
    };

    this.studios.set(id, instance);

    // 更新索引
    if (type === "place" && info.placeId > 0) {
      this.placeIdIndex.set(info.placeId, id);
    } else if (info.localPath) {
      this.localPathIndex.set(info.localPath, id);
    } else {
      this.placeNameIndex.set(info.placeName, id);
    }

    console.log(`[StudioManager] Registered: ${id}`);
    return instance;
  }

  /**
   * 通过 ID 注销 Studio
   */
  unregisterById(id: string): StudioInstance | null {
    const instance = this.studios.get(id);
    if (!instance) return null;

    // 清理索引
    if (instance.type === "place" && instance.placeId) {
      this.placeIdIndex.delete(instance.placeId);
    } else if (instance.localPath) {
      this.localPathIndex.delete(instance.localPath);
    } else {
      this.placeNameIndex.delete(instance.placeName);
    }

    this.studios.delete(id);
    this.wsMap.delete(id);
    console.log(`[StudioManager] Unregistered: ${id}`);
    return instance;
  }

  /**
   * 更新心跳时间
   */
  heartbeat(studioId: string, info?: StudioInfo): boolean {
    const studio = this.studios.get(studioId);
    if (!studio) return false;
    const updated = {
      ...studio,
      lastHeartbeat: Date.now(),
      ...(info?.methods ? { methods: info.methods } : {}),
    };
    this.studios.set(studioId, updated);
    return true;
  }

  /**
   * 通过 ID 获取 Studio
   */
  get(id: string): StudioInstance | undefined {
    return this.studios.get(id);
  }

  /**
   * 通过 placeId 获取 Studio
   */
  getByPlaceId(placeId: number): StudioInstance | undefined {
    const id = this.placeIdIndex.get(placeId);
    return id ? this.studios.get(id) : undefined;
  }

  /**
   * 通过 placeName 获取 Studio（本地文件）
   */
  getByPlaceName(placeName: string): StudioInstance | undefined {
    const id = this.placeNameIndex.get(placeName);
    return id ? this.studios.get(id) : undefined;
  }

  /**
   * 通过 localPath 获取 Studio（本地文件，自定义路径）
   */
  getByLocalPath(localPath: string): StudioInstance | undefined {
    const id = this.localPathIndex.get(localPath);
    return id ? this.studios.get(id) : undefined;
  }

  /**
   * 获取所有 Studio
   */
  getAll(): StudioInstance[] {
    return Array.from(this.studios.values());
  }

  /**
   * 添加日志
   */
  addLog(studioId: string, log: LogEntry): void {
    const studio = this.studios.get(studioId);
    if (!studio) return;

    const newLogs = [...studio.logs, log];
    const trimmedLogs =
      newLogs.length > MAX_LOGS ? newLogs.slice(-MAX_LOGS) : newLogs;
    this.studios.set(studioId, { ...studio, logs: trimmedLogs });
  }

  /**
   * 获取日志
   */
  getLogs(studioId: string, limit = 100): LogEntry[] {
    const studio = this.studios.get(studioId);
    if (!studio) return [];
    return studio.logs.slice(-limit);
  }

  /**
   * 更新 gameState
   */
  updateGameState(studioId: string, state: GameState): boolean {
    const studio = this.studios.get(studioId);
    if (!studio) return false;
    this.studios.set(studioId, { ...studio, gameState: state });
    return true;
  }

  /**
   * 绑定 WebSocket 连接
   */
  setWs(studioId: string, ws: WebSocket): void {
    this.wsMap.set(studioId, ws);
  }

  /**
   * 获取 WebSocket 连接
   */
  getWs(studioId: string): WebSocket | undefined {
    return this.wsMap.get(studioId);
  }

  /**
   * 是否有 WebSocket 连接
   */
  hasWs(studioId: string): boolean {
    return this.wsMap.has(studioId);
  }
}

// 单例
export const studioManager = new StudioManager();

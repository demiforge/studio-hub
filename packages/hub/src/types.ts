// Runtime 上报的方法描述符，直接对应 MCP tool 定义
export interface MethodDescriptor {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
  context?: "edit" | "play" | "both";
  target?: readonly ("server" | "client")[];
}

// Studio 的游戏状态
export type GameState = "edit" | "play";

// Studio 信息（从插件注册时获取）
export interface StudioInfo {
  placeId: number;
  placeName: string;
  creatorName?: string;
  creatorType?: string;
  gameId: number;
  userId: number;
  localPath?: string; // 本地模式下的自定义路径标识符
  methods?: MethodDescriptor[]; // Runtime 上报的可用方法
}

// Studio 实例
export interface StudioInstance {
  id: string; // "place:123456" 或 "local:MyGame" 或 "path:xxx"
  type: "place" | "local";
  placeId?: number; // 云场景
  placeName: string; // Place 名称 或 本地文件名
  creatorName?: string; // 创建者名称（云场景）
  creatorType?: string; // 创建者类型：User / Group
  gameId?: number;
  userId?: number;
  localPath?: string; // 本地模式下的自定义路径标识符
  connectedAt: Date;
  lastHeartbeat: number; // 最后心跳时间戳
  logs: LogEntry[]; // 日志历史
  methods: MethodDescriptor[]; // Runtime 上报的可用方法
  gameState: GameState; // 当前游戏状态
}

// 日志条目
export interface LogEntry {
  timestamp: number;
  source: string;
  level: string;
  message: string;
}

// HTTP API 响应
export interface StudioListResponse {
  studios: Array<{
    id: string;
    type: "place" | "local";
    placeId?: number;
    placeName: string;
    connectedAt: string;
    clientCount: number;
  }>;
}

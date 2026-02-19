import type { StudioInfo, MethodDescriptor, GameState } from "../types.js";

// ==================== 上行消息（Studio → Hub）====================

export interface HelloMessage {
  type: "hello";
  studioInfo: StudioInfo;
  methods: MethodDescriptor[];
  gameState: GameState;
}

export interface ResultMessage {
  type: "result";
  id: string;
  payload: {
    success: boolean;
    result?: unknown;
    error?: string;
    runtimeLogs?: Array<{ level: string; message: string }>;
  };
}

export interface StateMessage {
  type: "state";
  gameState: GameState;
}

export interface NotifyMessage {
  type: "notify";
  event: string;
  data: unknown;
}

export interface PongMessage {
  type: "pong";
}

export type UpstreamMessage =
  | HelloMessage
  | ResultMessage
  | StateMessage
  | NotifyMessage
  | PongMessage;

// ==================== 下行消息（Hub → Studio）====================

export interface WelcomeMessage {
  type: "welcome";
  studioId: string;
}

export interface CommandMessage {
  type: "command";
  id: string;
  method: string;
  params: Record<string, unknown>;
  target?: "server" | "client";
}

export interface SubscribeMessage {
  type: "subscribe";
  event: string;
}

export interface UnsubscribeMessage {
  type: "unsubscribe";
  event: string;
}

export interface PingMessage {
  type: "ping";
}

export type DownstreamMessage =
  | WelcomeMessage
  | CommandMessage
  | SubscribeMessage
  | UnsubscribeMessage
  | PingMessage;

// ==================== 工具函数 ====================

const VALID_UPSTREAM_TYPES = new Set([
  "hello",
  "result",
  "state",
  "notify",
  "pong",
]);

/** 解析上行消息（Studio → Hub） */
export function parseUpstreamMessage(raw: string): UpstreamMessage {
  const parsed = JSON.parse(raw);

  if (!parsed.type) {
    throw new Error("missing type");
  }

  if (!VALID_UPSTREAM_TYPES.has(parsed.type)) {
    throw new Error(`unknown type: ${parsed.type}`);
  }

  // 各消息类型的关键字段校验
  if (parsed.type === "hello") {
    if (!parsed.studioInfo || typeof parsed.studioInfo !== "object") {
      throw new Error("hello: missing or invalid studioInfo");
    }
    if (!Array.isArray(parsed.methods)) {
      throw new Error("hello: missing or invalid methods");
    }
    if (parsed.gameState !== "edit" && parsed.gameState !== "play") {
      throw new Error("hello: missing or invalid gameState");
    }
  } else if (parsed.type === "result") {
    if (typeof parsed.id !== "string" || parsed.id === "") {
      throw new Error("result: missing id");
    }
    if (
      !parsed.payload ||
      typeof parsed.payload !== "object" ||
      typeof parsed.payload.success !== "boolean"
    ) {
      throw new Error("result: missing or invalid payload");
    }
  } else if (parsed.type === "state") {
    if (parsed.gameState !== "edit" && parsed.gameState !== "play") {
      throw new Error("state: invalid gameState");
    }
  } else if (parsed.type === "notify") {
    if (typeof parsed.event !== "string") {
      throw new Error("notify: missing event");
    }
    if (parsed.data === undefined) {
      throw new Error("notify: missing data");
    }
  }

  return parsed as UpstreamMessage;
}

/** 序列化下行消息（Hub → Studio） */
export function serializeDownstreamMessage(msg: DownstreamMessage): string {
  return JSON.stringify(msg);
}

/** 检查方法在当前 gameState 下是否可用 */
export function isMethodAllowedForState(
  method: MethodDescriptor,
  gameState: GameState,
): boolean {
  const context = method.context ?? "both";
  if (context === "both") return true;
  return context === gameState;
}

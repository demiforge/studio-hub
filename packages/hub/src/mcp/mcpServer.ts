import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { discoverPluginToolsMultiLevel } from "../hub/pluginDiscovery.js";
import type { PluginToolDef } from "../hub/pluginTypes.js";
import { selectStudio, callStudioMethod } from "./studioSelector.js";
import { loadHubConfig, checkDependencies } from "../hub/hubConfig.js";
import { getPluginsDir } from "../hub/hubPaths.js";
import { ensureHubRunning } from "../utils/ensureHubRunning.js";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import {
  resolveFileParams,
  findToolDescriptor,
} from "../utils/fileResolver.js";

/**
 * 将 plugin.json 的 tool 描述符转换为 MCP Tool 格式
 * 每个 tool 添加可选的 _studioId 参数（多 Studio 场景下指定目标）
 */
function toMcpTools(pluginTools: ReadonlyArray<PluginToolDef>) {
  return pluginTools.map((tool) => {
    const extraProps: Record<string, Record<string, unknown>> = {
      _studioId: {
        type: "string",
        description:
          "目标 Studio ID（多个 Studio 连接时需要指定，单个 Studio 时可省略）",
      },
    };

    // 工具声明了 target → 添加 _target 框架参数
    if (tool.target && tool.target.length > 0) {
      extraProps._target = {
        type: "string",
        enum: [...tool.target],
        description:
          "执行目标（server 或 client），play 模式下用于指定脚本注入位置",
      };
    }

    return {
      name: tool.name,
      description: tool.description,
      inputSchema: {
        type: "object" as const,
        properties: {
          ...tool.inputSchema.properties,
          ...extraProps,
        },
        required: tool.inputSchema.required
          ? [...tool.inputSchema.required]
          : undefined,
      },
    };
  });
}

export interface McpServerOptions {
  readonly pluginTools?: ReadonlyArray<PluginToolDef>;
}

/**
 * 创建并启动 MCP Server（stdio 传输）
 *
 * 静态发现 plugin tools，tool 调用转发到 Hub HTTP API。
 */
export async function startMcpServer(
  options: McpServerOptions = {},
): Promise<Server> {
  // 确保 Hub 服务正在运行（MCP tool 调用需要通过 Hub HTTP API 转发）
  const port = parseInt(process.env.STUDIO_HUB_PORT || "35888", 10);
  try {
    const alreadyRunning = await ensureHubRunning(port);
    if (alreadyRunning) {
      console.error(`[MCP] Hub 服务已在运行 (port ${port})`);
    } else {
      console.error(`[MCP] Hub 服务已自动启动 (port ${port})`);
    }
  } catch (err) {
    console.error(`[MCP] Hub 服务启动失败: ${(err as Error).message}`);
    console.error(
      "[MCP] tool 调用将无法转发到 Studio，请手动运行 studio-hub serve",
    );
  }

  const pluginTools =
    options.pluginTools ??
    discoverPluginToolsMultiLevel({
      cwd: process.cwd(),
    });

  // 从 package.json 读取版本号
  const __mcpDirname = path.dirname(fileURLToPath(import.meta.url));
  const mcpPackageJsonPath = path.join(
    __mcpDirname,
    "..",
    "..",
    "package.json",
  );
  const mcpPackageJson = JSON.parse(
    fs.readFileSync(mcpPackageJsonPath, "utf-8"),
  );

  const server = new Server(
    { name: "studio-hub", version: mcpPackageJson.version },
    { capabilities: { tools: {} } },
  );

  // tools/list — 返回所有已安装插件的 tool 描述符
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: toMcpTools(pluginTools),
  }));

  // tools/call — 转发到 Hub HTTP API
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    if (!args) {
      return {
        content: [{ type: "text" as const, text: "参数不能为空" }],
        isError: true,
      };
    }

    // 提取并移除框架参数（不转发给 Studio handler）
    const { _studioId, _target, ...toolParams } = args as Record<
      string,
      unknown
    >;

    // x-file 参数解析：替换 file:// URI 为文件内容
    let resolvedParams = toolParams as Record<string, unknown>;
    const toolDef = findToolDescriptor(pluginTools, name);
    if (toolDef) {
      try {
        resolvedParams = resolveFileParams(resolvedParams, toolDef);
      } catch (e) {
        return {
          content: [
            {
              type: "text" as const,
              text: `文件参数解析失败: ${(e as Error).message}`,
            },
          ],
          isError: true,
        };
      }
    }

    try {
      const studioId = await selectStudio(
        typeof _studioId === "string" ? _studioId : undefined,
      );

      const result = await callStudioMethod(
        studioId,
        name,
        resolvedParams,
        30,
        typeof _target === "string" ? _target : undefined,
      );

      if (!result.success) {
        return {
          content: [
            { type: "text" as const, text: result.error ?? "调用失败" },
          ],
          isError: true,
        };
      }

      const text =
        typeof result.result === "string"
          ? result.result
          : JSON.stringify(result.result, null, 2);

      return {
        content: [{ type: "text" as const, text }],
      };
    } catch (err) {
      return {
        content: [{ type: "text" as const, text: (err as Error).message }],
        isError: true,
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);

  // stderr 日志（不能用 console.log，会破坏 stdio JSON-RPC）
  console.error(
    `[MCP] Studio Hub MCP Server started (${pluginTools.length} tools)`,
  );

  // 检查项目级 hub.json 依赖
  const hubConfig = loadHubConfig(process.cwd());
  if (hubConfig && hubConfig.plugins.dependencies.length > 0) {
    const { missing } = checkDependencies(
      hubConfig.plugins.dependencies,
      getPluginsDir(),
    );
    if (missing.length > 0) {
      console.error(`[MCP] ⚠️  hub.json 依赖未安装: ${missing.join(", ")}`);
    }
  }

  return server;
}

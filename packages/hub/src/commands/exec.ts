const PORT = parseInt(process.env.STUDIO_HUB_PORT || "35888", 10);

export interface ExecArgs {
  readonly method: string;
  readonly paramsJson?: string;
  readonly target?: string;
  readonly studioId?: string;
}

/**
 * 从 process.argv 解析 exec 命令参数
 *
 * studio-hub exec <method> [paramsJSON] [--target env] [--studio id]
 */
export function parseExecArgs(argv: readonly string[]): ExecArgs {
  const rawArgs = argv.slice(3);

  let method: string | undefined;
  let paramsJson: string | undefined;
  let target: string | undefined;
  let studioId: string | undefined;

  let i = 0;
  while (i < rawArgs.length) {
    const arg = rawArgs[i];

    if (arg === "--target" || arg === "-t") {
      target = rawArgs[i + 1];
      if (!target) {
        console.error("❌ --target 需要指定执行环境 (server / client)");
        process.exit(1);
      }
      i += 2;
      continue;
    }

    if (arg === "--studio" || arg === "-s") {
      studioId = rawArgs[i + 1];
      if (!studioId) {
        console.error("❌ --studio 需要指定 Studio ID");
        process.exit(1);
      }
      i += 2;
      continue;
    }

    // 位置参数：第一个是 method，第二个是 paramsJSON
    if (!method) {
      method = arg;
    } else if (paramsJson === undefined) {
      paramsJson = arg;
    }

    i++;
  }

  if (!method) {
    console.error("❌ 缺少 method 参数");
    console.error(
      "   用法: studio-hub exec <method> [paramsJSON] [--target env] [--studio id]",
    );
    process.exit(1);
  }

  return { method, paramsJson, target, studioId };
}

/**
 * 从 stdin 读取 JSON 参数
 */
async function readStdinJson(): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer);
  }
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  if (!raw) return {};

  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("stdin 中的 JSON 无效");
  }
}

interface StudioEntry {
  readonly id: string;
  readonly placeName: string;
}

/**
 * 选择目标 Studio
 *
 * - 单个 Studio → 自动选择
 * - 多个 Studio + --studio → 验证并返回
 * - 多个 Studio + 无指定 → 报错并列出
 * - 无 Studio → 报错
 */
async function selectStudio(studioId?: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`http://localhost:${PORT}/api/studios`);
  } catch {
    throw new Error("Hub 服务未运行。请先启动: studio-hub serve");
  }

  if (!response.ok) {
    throw new Error(`Hub API 请求失败: ${response.status}`);
  }

  const data = (await response.json()) as {
    studios: readonly StudioEntry[];
  };

  if (data.studios.length === 0) {
    throw new Error(
      "没有连接的 Studio。请先使用 'studio-hub open <place.rbxl>' 打开 Studio。",
    );
  }

  if (data.studios.length === 1) {
    return data.studios[0].id;
  }

  if (studioId) {
    const found = data.studios.find((s) => s.id === studioId);
    if (!found) {
      const available = data.studios
        .map((s) => `  - ${s.id} (${s.placeName})`)
        .join("\n");
      throw new Error(
        `Studio "${studioId}" 不存在。可用的 Studio:\n${available}`,
      );
    }
    return found.id;
  }

  const available = data.studios
    .map((s) => `  - ${s.id} (${s.placeName})`)
    .join("\n");
  throw new Error(
    `多个 Studio 连接中，请通过 --studio 指定目标:\n${available}`,
  );
}

/**
 * hub exec <method> [paramsJSON] [--target env] [--studio id]
 *
 * 调用已连接 Studio 的插件方法。与 run 对齐，区别是不管 Studio 生命周期。
 * 结果输出到 stdout，状态/错误输出到 stderr。
 */
export async function execCommand(args: ExecArgs): Promise<void> {
  const { method, target } = args;

  // 解析参数：命令行 JSON 或 stdin
  let params: unknown = {};
  if (args.paramsJson) {
    try {
      params = JSON.parse(args.paramsJson);
    } catch {
      console.error(`❌ 无效的 JSON 参数: ${args.paramsJson}`);
      process.exit(1);
    }
  } else if (!process.stdin.isTTY) {
    try {
      params = await readStdinJson();
    } catch (e) {
      console.error(`❌ ${(e as Error).message}`);
      process.exit(1);
    }
  }

  try {
    const studioId = await selectStudio(args.studioId);

    const body: Record<string, unknown> = { method, params, timeout: 30 };
    if (target) {
      body.target = target;
    }

    const response = await fetch(
      `http://localhost:${PORT}/api/studios/${encodeURIComponent(studioId)}/call`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );

    const result = (await response.json()) as {
      success: boolean;
      result?: unknown;
      error?: string;
    };

    if (result.success) {
      const output =
        result.result === undefined
          ? "null"
          : typeof result.result === "string"
            ? result.result
            : JSON.stringify(result.result, null, 2);
      console.log(output);
    } else {
      console.error(`❌ ${result.error ?? "调用失败"}`);
      process.exit(1);
    }
  } catch (err) {
    console.error(`❌ ${(err as Error).message}`);
    process.exit(1);
  }
}

export function showExecHelp(): void {
  console.log(`
Studio Hub - exec 命令

用法:
  studio-hub exec <method> [paramsJSON] [options]
  echo '{"code":"..."}' | studio-hub exec <method>

描述:
  调用已连接 Studio 的插件方法。需要先通过 studio-hub open 打开 Studio。
  参数与 studio-hub run 对齐，区别是 exec 不需要指定 place 文件。
  结果输出到 stdout，状态/错误输出到 stderr，便于管道组合。

参数:
  method        插件方法名（如 execute、getStudioInfo、startGame）
  paramsJSON    方法参数（JSON 字符串），省略时从 stdin 读取

选项:
  --target, -t <env>    执行环境: server / client（play 模式必填）
  --studio, -s <id>     目标 Studio ID（多个 Studio 连接时指定）
  -h, --help            显示此帮助信息

Studio ID 格式:
  place:<placeId>       云场景      例: place:123456789
  local:<placeName>     本地文件    例: local:MyGame.rbxl
  path:<absolutePath>   绝对路径    例: path:/Users/me/MyGame.rbxl

示例:
  # 执行 Lua 代码
  studio-hub exec execute '{"code":"return 1+1"}'

  # 执行本地文件（x-file 协议）
  studio-hub exec execute '{"code":"file:///path/to/script.lua"}'

  # 获取 Studio 信息
  studio-hub exec getStudioInfo

  # 启动/停止游戏
  studio-hub exec startGame
  studio-hub exec stopGame

  # play 模式 — 指定执行环境
  studio-hub exec execute '{"code":"return 1+1"}' --target server
  studio-hub exec execute '{"code":"return game.Players.LocalPlayer.Name"}' -t client

  # 从 stdin 传参
  echo '{"code":"return game.PlaceId"}' | studio-hub exec execute

  # 多 Studio — 指定目标
  studio-hub exec execute '{"code":"return 1+1"}' --studio local:MyGame.rbxl

环境变量:
  STUDIO_HUB_PORT  Hub 服务端口（默认: 35888）
`);
}

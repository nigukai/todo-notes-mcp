# todo-notes-mcp

给 **「待办管理与便签」** 桌面应用用的 **MCP 服务**：让 AI 助手直接查/加/改你的待办、项目、日程，
不用截图、不用点鼠标。

> 这是配套项目，**应用本体**（Electron exe）在另一个仓库。
> 应用从 **v2.5.0** 起内置了本地接口（`127.0.0.1:7788`），本项目就是它的 AI 封装。

## 前置条件

1. 装好「待办管理与便签」**v2.5.0 或更新**版本
2. 双击运行它一次（应用会自动生成访问令牌，并开启本地接口）
3. 本机有 **Node.js 18+**

## 安装（三种方式，任选）

### 方式 1：一键安装器（推荐）

```bash
git clone <本仓库地址> todo-notes-mcp
cd todo-notes-mcp
node install.js            # 预览：诊断环境 + 打印所有可粘贴的配置
node install.js --yes      # 真的写入检测到的 AI 客户端（会先备份原配置）
```

安装器会：
- 找到应用数据目录、读令牌、调 `/api/health` 确认应用在线
- 检测本机的 Hermes / Claude Desktop / Cursor，把本服务注册进去
- 最后启动一次服务自检，确认 14 个工具都能列出来

### 方式 2：手工写配置

任何支持 MCP 的客户端都接受这段配置（把路径换成你 clone 下来的实际位置）：

```json
{
  "mcpServers": {
    "todo-notes": {
      "command": "node",
      "args": ["C:/path/to/todo-notes-mcp/server.js"]
    }
  }
}
```

| 客户端 | 配置文件 |
|---|---|
| Claude Desktop (Windows) | `%APPDATA%\Claude\claude_desktop_config.json` |
| Claude Desktop (macOS) | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Cursor | `~/.cursor/mcp.json` |
| VS Code | `.vscode/mcp.json`（键名用 `servers`，并加 `"type": "stdio"`） |
| Hermes | `hermes mcp add todo-notes --command node --args "<绝对路径>/server.js"` |

### 方式 3：让 AI 自己装

把仓库里的 [`AGENTS.md`](AGENTS.md) 丢给你的 AI 助手（或直接说「按 AGENTS.md 安装」），
里面是给它看的完整步骤、验证方法和失败回退。

## 提供的工具（14 个）

| 工具 | 作用 | 必填参数 |
|---|---|---|
| `app_health` | 应用状态、条数、数据文件位置 | — |
| `todo_list` | 查事项（状态 / 关键词 / 项目过滤） | — |
| `todo_add` | 新增事项 | `title` |
| `todo_update` | 改事项字段 | `id` |
| `todo_complete` / `todo_cancel` | 标记完成 / 取消 | `id` |
| `todo_delete` | 彻底删除 | `id`, `confirm: true` |
| `project_list` | 查项目（含关联待办数） | — |
| `project_add` | 新增项目 | — |
| `project_link` | 把事项关联到项目 | `todoId`, `projectId` |
| `schedule_list` | 列日程 | — |
| `schedule_add` | 新增日程 | `title`, `startTime` |
| `dashboard_query` | 看板聚合（week / month / months / custom） | — |
| `data_backup` | 立刻做一份数据快照 | — |

**通过工具做的改动会立刻出现在应用界面里**（应用主进程写入后广播刷新）。

## 它是怎么连上应用的

```
AI 客户端 ──stdio(JSON-RPC)──▶ server.js ──HTTP(127.0.0.1:7788)──▶ 应用主进程 ──▶ data.json
                                    │                                      │
                                    └── 令牌来自 %APPDATA%\todo-notes-app\api.token
```

- **不直接读写数据文件**：应用持有内存态，直写会被覆盖，所以一切都走应用的接口
- 令牌与端口自动从应用数据目录读取，**不需要你手工填**
- 接口只监听回环地址，且每个请求都要令牌

## 排错

见 [`docs/troubleshooting.md`](docs/troubleshooting.md)。最常见的两条：

| 现象 | 原因 | 解决 |
|---|---|---|
| 工具调用报「连不上应用」 | 应用没运行 | 双击 exe，保持运行（最小化即可） |
| 报「找不到访问令牌」 | 应用从未启动过 | 启动一次应用，会自动生成 `api.token` |

## 目录结构

```
todo-notes-mcp/
├─ server.js            MCP 服务（14 个工具）
├─ install.js           一键安装器（诊断 / 注册 / 自检）
├─ lib/client.js        与应用本地接口通信的最小客户端
├─ docs/api.md          应用本地接口的完整参考
├─ docs/troubleshooting.md
├─ AGENTS.md            给 AI 助手看的安装说明
└─ README.md
```

## 许可

MIT。应用本体（Electron 部分）不在本仓库。

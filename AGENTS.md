# AGENTS.md — 给 AI 助手的安装手册

> 你的任务：把本仓库的 MCP 服务注册到当前这台机器上的 AI 客户端，并**验证它真的能用**。
> 面向对象是 AI 助手，所以每一步都给了判定条件和失败分支。请按顺序执行，不要跳步。

---

## 0. 目标与验收标准

| 验收项 | 通过标准 |
|---|---|
| 环境 | Node ≥ 18；应用数据目录里有 `api.token` |
| 连通 | `GET http://127.0.0.1:<port>/api/health` 返回 `{ok:true, version, counts}` |
| 注册 | 客户端配置里出现 `todo-notes` 条目（或用 `hermes mcp list` 能查到） |
| 自检 | 启动服务后 `tools/list` 返回 **14** 个工具，其中一个叫 `app_health` |

四项全过才算完成。任何一项失败，按第 5 节的分支处理并**如实报告**，不要假装成功。

---

## 1. 环境探测（只读，先做）

```bash
node -v                       # 需要 >= v18（用到内置 fetch 与 AbortSignal.timeout）
```

定位应用数据目录（Electron 的 `app.getPath('userData')`）：

| 平台 | 路径 |
|---|---|
| Windows | `%APPDATA%\todo-notes-app` |
| macOS | `~/Library/Application Support/todo-notes-app` |
| Linux | `${XDG_CONFIG_HOME:-~/.config}/todo-notes-app` |

检查两个文件是否存在：

```bash
cat "<数据目录>/api.json"      # {"enabled": true, "port": 7788}
cat "<数据目录>/api.token"     # 一串 32 位左右的令牌
```

- **两个文件都没有** → 应用从未启动过。**先请用户启动一次应用**（双击 exe），再继续。不要自己创建这两个文件。
- `api.json` 里 `enabled: false` → 用户在主动关闭接口。**停下来问用户**是否要开启，不要擅自改。
- 只有 `api.token` 没有 `api.json` → 正常（老版本可能没写配置），按默认端口 7788 处理。

## 2. 连通性检查

```bash
TOKEN=$(cat "<数据目录>/api.token")
curl -s -H "X-Api-Token: $TOKEN" http://127.0.0.1:7788/api/health
```

判定：

- 返回 `{"ok":true,...}` → 通过，记下 `counts`（事项/项目/日程条数），报告时要用
- `HTTP 401` → 令牌不对：可能应用重启过（令牌只在缺失时重新生成）或数据目录不是这个
- 连不上 → 应用没运行；请用户启动后重试
- 返回 HTML 其它东西 → 端口被别的程序占用；读 `api.json` 换个端口或提示用户

## 3. 注册

### 3.1 优先用安装器（会做备份，并自带自检）

```bash
node install.js                  # 预览：只打印，不改文件
node install.js --yes            # 写入检测到的客户端（Hermes 的交互确认会自动回答 Y）
node install.js --client hermes --yes   # 只注册 Hermes
```

安装器自动处理：Hermes（若 `hermes` 在 PATH）、Claude Desktop、Cursor。

### 3.2 安装器不可用时，手工写配置

把 `<ABS>/server.js` 换成 **本仓库 server.js 的绝对路径**（用正斜杠或双反斜杠）：

```json
{
  "mcpServers": {
    "todo-notes": {
      "command": "node",
      "args": ["<ABS>/server.js"]
    }
  }
}
```

各客户端位置：

| 客户端 | 文件 | 备注 |
|---|---|---|
| Claude Desktop (Win) | `%APPDATA%\Claude\claude_desktop_config.json` | |
| Claude Desktop (mac) | `~/Library/Application Support/Claude/claude_desktop_config.json` | |
| Cursor | `~/.cursor/mcp.json` | |
| VS Code | `.vscode/mcp.json` | 键名是 `servers`，条目要加 `"type": "stdio"` |
| Hermes | — | `printf 'Y\n' \| hermes mcp add todo-notes --command node --args "<ABS>/server.js"`（命令会交互询问 `Enable all 14 tools?`，**必须回答 Y**，否则会被当成取消） |

**改任何已有配置文件之前：先备份**（复制成 `*.bak-<时间戳>`），并保留其它已有条目，只**新增** `todo-notes`。

**Hermes 特别注意**：`hermes mcp add` 会先连一次服务并打印工具列表，然后交互询问
`Enable all 14 tools? [Y/n/select]`。非交互环境下**不加 `Y` 会被当成取消**（退出码仍是 0，
所以不能只看退出码判断成功）。判定成功要看输出里有没有：

```
✓ Saved 'todo-notes' to ~/AppData/Local/hermes/config.yaml (14/14 tools enabled)
```

注册后需要 `/reload-mcp` 或在 AI 客户端里**开新会话**才会加载这些工具。

## 4. 自检（必须做）

```bash
node install.js --verify
```

或者手工：

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{}}}' | node server.js
echo '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node server.js
```

期望：第一条返回 `serverInfo.name = "todo-notes"`；第二条 `tools` 数组长度 **14**。

再挑一个只读工具实跑一次（注意：这里的 `echo` 是同步发送，实际调用请看下面）：

```bash
printf '%s\n' \
 '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{}}}' \
 '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"app_health","arguments":{}}}' \
 | node server.js
```

期望：第二行 result 里 `content[0].text` 是 `{"ok":true,...}` 的 JSON 字符串。

## 5. 失败分支

| 现象 | 判断 | 处理 |
|---|---|---|
| `node -v` < 18 | 环境不满足 | 告知用户升级 Node，**停止** |
| 没有 `api.token` | 应用没启动过 | 请用户启动应用，然后从第 1 节重来 |
| health 连不上 | 应用没运行 / 端口不符 | 请用户启动；仍不行就让用户看 `api.json` 的 port |
| 401 | 令牌失效 | 提示用户：关闭应用 → 删除 `api.token` → 重启应用（会重新生成），再重试 |
| `tools/list` 少于 14 | 版本不匹配 | 说明本仓库版本与应用版本不配套，请用户更新到匹配版本 |
| 写入配置后客户端仍看不到工具 | 客户端没重启 | 请用户**完全退出并重开**客户端（不是关窗口） |

**任何情况下都不要**：伪造 health 结果、替用户创建 `api.token`、直接改写应用的数据文件、把令牌贴到聊天或日志里。

## 6. 完成后怎么向用户汇报

用一段话说清四件事：

1. 应用版本与数据规模（来自 `app_health` 的 `counts`）
2. 注册到了哪个客户端、配置文件路径
3. 自检结果（14 个工具是否都列出）
4. 下一步该做什么（重启客户端；之后可以直接说人话让它操作待办）

示例：

> 已把 `todo-notes` 注册到 Hermes（配置在 `%LOCALAPPDATA%\hermes\config.yaml`）。
> 应用在线：v2.5.0，事项 396 / 项目 129 / 日程 6。自检通过，14 个工具全部可用。
> 重启 Hermes 后生效；之后你可以直接说「把这周没完成的待办列出来」。

## 7. 安全边界（必须遵守）

- 本服务**只连本机回环** `127.0.0.1`，不要尝试改成外网可用
- 令牌只从数据目录读取，**不要**写进配置文件、不要 echo 到日志、不要询问用户
- 删除类操作必须要求 `confirm: true`；批量删除前先列出将被删的条目让用户确认
- 写操作（新增/修改/完成/取消）可以执行，但**成批修改超过 20 条时先向用户说明范围**

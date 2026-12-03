# 应用本地接口（L1）参考

「待办管理与便签」应用 **v2.5.0+** 内置的 HTTP 接口。本 MCP 服务就是它的封装；
你也可以直接用 curl / 脚本调用。

## 基本信息

| 项 | 值 |
|---|---|
| 地址 | `http://127.0.0.1:7788`（**只监听回环**，外部网络访问不到） |
| 鉴权 | 每个请求带 `X-Api-Token: <令牌>`（也接受 `Authorization: Bearer <令牌>`） |
| 令牌 | `<数据目录>/api.token`，首次启动应用时自动生成 |
| 开关/端口 | `<数据目录>/api.json`：`{"enabled": true, "port": 7788}` |
| 编码 | 请求与响应均为 **UTF-8** JSON |
| 体积上限 | 请求体 2MB |

数据目录：Windows `%APPDATA%\todo-notes-app` · macOS `~/Library/Application Support/todo-notes-app` · Linux `~/.config/todo-notes-app`

## 通用约定

- 所有成功响应都带 `"ok": true`
- 失败响应 `{ "ok": false, "error": "说明" }`，HTTP 状态码有意义：

| 状态码 | 含义 |
|---|---|
| 400 | 参数不合法（含「请求体不是合法的 UTF-8」） |
| 401 | 令牌缺失或错误 |
| 403 | 非本机回环来源 |
| 404 | 资源不存在 / 未知接口 |
| 428 | 删除操作没有显式带 `confirm=true` |
| 500 | 服务端异常 |

## 接口

### GET /api/health

```json
{
  "ok": true,
  "version": "2.5.0",
  "counts": { "todos": 396, "projects": 129, "schedules": 6, "notes": 1 },
  "updatedAt": "2026-12-02T07:07:18.574Z",
  "paths": { "data": "…\\todo-notes-app\\data.json" }
}
```

### 事项

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/todos?status=&q=&project=&limit=` | `status` ∈ pending/completed/cancelled；`q` 搜标题与备注；`limit` 默认 500、上限 5000。返回项额外带 `projectNo` / `projectName` |
| GET | `/api/todos/:id` | 单条 |
| POST | `/api/todos` | body：`{title*, remark, projectId, createdAt, status}` |
| PATCH | `/api/todos/:id` | body 任意子集：`title/remark/projectId/status/createdAt/completedAt` |
| POST | `/api/todos/:id/complete` | 置为已完成并填完成时间 |
| POST | `/api/todos/:id/cancel` | 置为已取消 |
| POST | `/api/todos/:id/reopen` | 置回待完成 |
| DELETE | `/api/todos/:id?confirm=true` | 彻底删除 |

时间格式统一 `YYYY-MM-DD HH:mm`（`createdAt` 只取前 16 位）。

### 项目

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects?q=&customer=` | `q` 搜客户/项目号/合同号/设计文件编号/项目名称/备注；返回项带 `todoCount` |
| POST | `/api/projects` | body：`{customer, date, projectNo, contractNo, designNo, projectName, remark}`（项目名与项目号至少一个） |
| PATCH | `/api/projects/:id` | 改字段 |
| DELETE | `/api/projects/:id?confirm=true` | 删除项目，**并把关联的待办解除关联**（待办本身保留） |
| POST | `/api/projects/:id/link` | body：`{todoId}`，把该待办关联到此项目 |

### 日程 / 看板 / 备份

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/schedules` | 按开始时间升序 |
| POST | `/api/schedules` | body：`{title*, startTime*, endTime, remindBeforeStart, remindBeforeEnd}`，时间 `YYYY-MM-DDTHH:mm` |
| GET | `/api/dashboard?range=week\|month\|months\|custom&from=&to=&months=` | 见下 |
| POST | `/api/backup` | 立刻快照，返回 `{file}` |

**看板返回**：

```json
{
  "ok": true,
  "range": { "from": "2026-12-01", "to": "2026-12-31", "grain": "day" },
  "totals": {
    "projects": 1, "customers": 1, "todos": 8,
    "completed": 4, "pending": 3, "cancelled": 1,
    "doneInRange": 5, "linked": 1,
    "completionRate": 50, "linkRate": 13
  },
  "buckets": ["2026-12-01", "2026-12-02", "…"],
  "series": { "projects": [], "todosNew": [], "todosDone": [] },
  "byCustomer": [{ "label": "示例客户A", "value": 1 }]
}
```

口径：`projects/todos` 按**创建日期**落在范围内统计；`doneInRange` 是**完成日期**落在范围内的条数
（所以可能大于范围内新增数）；`completionRate` 是「范围内新增里已完成的比例」。

## ⚠️ 中文编码（最常踩的坑）

Windows 上用 `curl -d '{"title":"中文"}'` 会按 **GBK** 发送，服务端会返回：

```json
{"ok":false,"error":"请求体不是合法的 UTF-8。Windows 上用 curl 时请先把中文写入 UTF-8 文件，再用 --data-binary @file 发送"}
```

正确姿势：

```bash
# 1) 用能明确写 UTF-8 的工具生成请求体
python -c "import json;json.dump({'title':'复核 BOM'},open('body.json','w',encoding='utf-8'),ensure_ascii=False)"

# 2) 用 --data-binary 发送
curl -s -X POST http://127.0.0.1:7788/api/todos \
     -H "X-Api-Token: $TOKEN" -H "Content-Type: application/json" \
     --data-binary @body.json
```

## 行为说明

- **写操作立即落盘**（不等防抖），并广播给界面刷新 —— 你通过接口改的数据会立刻出现在应用窗口里
- 所有写入都会在 `<数据目录>/audit.jsonl` 留一行（时间 / 原因 / 字节数 / 条数）
- 应用启动时会在 `<数据目录>/backups/` 留一份快照（最多 20 份）

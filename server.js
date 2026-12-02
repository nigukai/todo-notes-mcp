#!/usr/bin/env node
'use strict'

/**
 * 待办管理与便签 · MCP 服务（stdio）
 *
 * 通过应用内置的本地接口（127.0.0.1:7788）操作数据，提供 14 个工具。
 * 需要应用正在运行；端口/令牌从应用数据目录自动读取，无需手工配置。
 *
 * 手工试跑：
 *   echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{}}}' | node server.js
 */

const readline = require('readline')
const { ApiClient } = require('./lib/client')

const PROTOCOL = '2024-11-05'
const SERVER_INFO = { name: 'todo-notes', version: '1.0.0' }

const api = new ApiClient()

const S = (t, d, extra = {}) => ({ type: t, description: d, ...extra })

const TOOLS = [
  {
    name: 'app_health',
    description: '查看应用状态：版本、事项/项目/日程条数、数据文件位置。用于确认接口可用。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => api.health()
  },
  {
    name: 'todo_list',
    description: '查询待办事项。可按状态、关键词、关联项目过滤，按创建时间倒序，最多 500 条。',
    inputSchema: {
      type: 'object',
      properties: {
        status: S('string', 'pending / completed / cancelled，留空为全部', { enum: ['pending', 'completed', 'cancelled'] }),
        keyword: S('string', '在标题与备注里搜索'),
        project: S('string', '项目 id（可用 project_list 查）'),
        limit: S('number', '返回条数上限，默认 500')
      },
      additionalProperties: false
    },
    run: (a) => api.listTodos({ status: a.status, q: a.keyword, project: a.project, limit: a.limit })
  },
  {
    name: 'todo_add',
    description: '新增一条待办。可选关联项目（projectId）与指定创建时间（YYYY-MM-DD HH:mm）。',
    inputSchema: {
      type: 'object',
      properties: {
        title: S('string', '事项内容（必填）'),
        remark: S('string', '备注'),
        projectId: S('string', '关联的项目 id'),
        createdAt: S('string', '创建时间，默认当前时间')
      },
      required: ['title'],
      additionalProperties: false
    },
    run: (a) => api.addTodo(a)
  },
  {
    name: 'todo_update',
    description: '修改一条待办的部分字段（标题 / 备注 / 关联项目 / 状态 / 时间）。',
    inputSchema: {
      type: 'object',
      properties: {
        id: S('string', '事项 id（必填）'),
        title: S('string', '新标题'),
        remark: S('string', '新备注'),
        projectId: S('string', '新关联项目 id（传空字符串表示解除）'),
        status: S('string', 'pending / completed / cancelled', { enum: ['pending', 'completed', 'cancelled'] }),
        createdAt: S('string', '创建时间'),
        completedAt: S('string', '完成时间')
      },
      required: ['id'],
      additionalProperties: false
    },
    run: (a) => { const { id, ...body } = a; return api.patchTodo(id, body) }
  },
  {
    name: 'todo_complete',
    description: '把一条待办标记为已完成（自动填完成时间）。',
    inputSchema: { type: 'object', properties: { id: S('string', '事项 id') }, required: ['id'], additionalProperties: false },
    run: (a) => api.setStatus(a.id, 'complete')
  },
  {
    name: 'todo_cancel',
    description: '把一条待办标记为已取消。',
    inputSchema: { type: 'object', properties: { id: S('string', '事项 id') }, required: ['id'], additionalProperties: false },
    run: (a) => api.setStatus(a.id, 'cancel')
  },
  {
    name: 'todo_delete',
    description: '彻底删除一条待办（不可恢复）。必须显式传 confirm=true。',
    inputSchema: {
      type: 'object',
      properties: { id: S('string', '事项 id'), confirm: S('boolean', '必须为 true 才会执行删除') },
      required: ['id', 'confirm'],
      additionalProperties: false
    },
    run: (a) => {
      if (a.confirm !== true) throw new Error('删除需要 confirm=true')
      return api.deleteTodo(a.id)
    }
  },
  {
    name: 'project_list',
    description: '查询项目记录（含每个项目关联的待办数）。可按关键词或客户精确过滤。',
    inputSchema: {
      type: 'object',
      properties: { keyword: S('string', '搜索词'), customer: S('string', '客户名称（精确匹配）') },
      additionalProperties: false
    },
    run: (a) => api.listProjects({ q: a.keyword, customer: a.customer })
  },
  {
    name: 'project_add',
    description: '新增一条项目记录。项目名与项目号至少填一个。',
    inputSchema: {
      type: 'object',
      properties: {
        customer: S('string', '客户'),
        date: S('string', '日期 YYYY-MM-DD'),
        projectNo: S('string', '项目号'),
        contractNo: S('string', '合同号'),
        designNo: S('string', '设计文件编号'),
        projectName: S('string', '项目名称'),
        remark: S('string', '备注')
      },
      additionalProperties: false
    },
    run: (a) => api.addProject(a)
  },
  {
    name: 'project_link',
    description: '把某条待办关联到某个项目。',
    inputSchema: {
      type: 'object',
      properties: { todoId: S('string', '事项 id'), projectId: S('string', '项目 id') },
      required: ['todoId', 'projectId'],
      additionalProperties: false
    },
    run: (a) => api.linkProject(a.projectId, a.todoId)
  },
  {
    name: 'schedule_list',
    description: '列出全部日程（按开始时间升序）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => api.listSchedules()
  },
  {
    name: 'schedule_add',
    description: '新增一条日程。时间格式 YYYY-MM-DDTHH:mm。',
    inputSchema: {
      type: 'object',
      properties: {
        title: S('string', '日程标题'),
        startTime: S('string', '开始时间 YYYY-MM-DDTHH:mm'),
        endTime: S('string', '结束时间，默认等于开始时间'),
        remindBeforeStart: S('number', '开始前几分钟提醒，默认 30'),
        remindBeforeEnd: S('number', '结束前几分钟提醒，默认 10')
      },
      required: ['title', 'startTime'],
      additionalProperties: false
    },
    run: (a) => api.addSchedule(a)
  },
  {
    name: 'dashboard_query',
    description: '数据看板聚合：项目数/客户数/事项数/完成率/关联率，按客户分布与按时间分桶序列。range 可选 week / month / months / custom。',
    inputSchema: {
      type: 'object',
      properties: {
        range: S('string', 'week | month | months | custom，默认 month', { enum: ['week', 'month', 'months', 'custom'] }),
        from: S('string', '自定义开始日期 YYYY-MM-DD'),
        to: S('string', '自定义结束日期 YYYY-MM-DD'),
        months: S('number', 'range=months 时的月数，默认 12')
      },
      additionalProperties: false
    },
    run: (a) => api.dashboard({ range: a.range, from: a.from, to: a.to, months: a.months })
  },
  {
    name: 'data_backup',
    description: '立刻为当前数据做一份快照（写入应用数据目录的 backups/），返回文件路径。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => api.backup()
  }
]

const TOOL_MAP = Object.fromEntries(TOOLS.map(t => [t.name, t]))

let pending = 0

function reply (id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
}
function replyError (id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n')
}

async function onMessage (msg) {
  const { id, method, params } = msg || {}
  if (method === 'initialize') {
    return reply(id, { protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: SERVER_INFO })
  }
  if (method === 'notifications/initialized' || method === 'initialized') return
  if (method === 'ping') return reply(id, {})
  if (method === 'tools/list') {
    return reply(id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) })
  }
  if (method === 'tools/call') {
    const name = params && params.name
    const args = (params && params.arguments) || {}
    const tool = TOOL_MAP[name]
    if (!tool) return replyError(id, -32602, '未知工具：' + name)
    try {
      const result = await tool.run(args)
      return reply(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] })
    } catch (e) {
      return reply(id, { content: [{ type: 'text', text: '调用失败：' + e.message }], isError: true })
    }
  }
  if (id !== undefined) replyError(id, -32601, '未知方法：' + method)
}

const rl = readline.createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const t = line.trim()
  if (!t) return
  let msg
  try { msg = JSON.parse(t) } catch (e) { console.error('[mcp] 无法解析的输入行'); return }
  pending++
  onMessage(msg)
    .catch(err => console.error('[mcp] 处理失败:', err))
    .finally(() => { pending-- })
})

// stdin 关闭后不要立刻退出：等未完成的请求返回（例如 `echo ... | node server.js` 的用法）
rl.on('close', () => {
  const started = Date.now()
  const tick = () => {
    if (pending <= 0 || Date.now() - started > 15000) process.exit(0)
    else setTimeout(tick, 50)
  }
  tick()
})

console.error(`[todo-notes-mcp] 就绪 → ${api.base}（数据目录 ${api.dataDir}）`)

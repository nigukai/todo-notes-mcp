'use strict'

/**
 * 与应用本地接口（L1）通信的最小客户端。
 *
 * 应用在 127.0.0.1:<port> 上提供服务，端口与令牌来自应用数据目录：
 *   api.json   { "enabled": true, "port": 7788 }
 *   api.token  一串随机字符
 */

const fs = require('fs')
const path = require('path')
const os = require('os')

/** 各平台的默认数据目录（Electron 的 userData） */
function defaultDataDirs () {
  const home = os.homedir()
  const appName = 'todo-notes-app'
  if (process.platform === 'win32') {
    const roam = process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
    return [path.join(roam, appName)]
  }
  if (process.platform === 'darwin') {
    return [path.join(home, 'Library', 'Application Support', appName)]
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(home, '.config')
  return [path.join(xdg, appName)]
}

function resolveDataDir (explicit) {
  if (explicit) return explicit
  if (process.env.TODO_DATA_DIR) return process.env.TODO_DATA_DIR
  for (const d of defaultDataDirs()) {
    if (fs.existsSync(path.join(d, 'api.token')) || fs.existsSync(path.join(d, 'data.json'))) return d
  }
  return defaultDataDirs()[0]
}

function readJson (file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { return fallback }
}

function readConfig (dataDir) {
  const cfg = readJson(path.join(dataDir, 'api.json'), {})
  return {
    enabled: cfg.enabled !== false,
    port: Number(cfg.port) || 7788
  }
}

function readToken (dataDir) {
  try {
    const t = fs.readFileSync(path.join(dataDir, 'api.token'), 'utf8').trim()
    return t.length >= 16 ? t : ''
  } catch (e) { return '' }
}

class ApiClient {
  constructor (opts = {}) {
    this.dataDir = resolveDataDir(opts.dataDir)
    const cfg = readConfig(this.dataDir)
    this.port = opts.port || Number(process.env.TODO_API_PORT) || cfg.port
    this.token = opts.token || process.env.TODO_API_TOKEN || readToken(this.dataDir)
    this.base = `http://127.0.0.1:${this.port}`
  }

  get available () { return !!this.token }

  async request (method, endpoint, { query, body } = {}) {
    if (!this.token) {
      throw new Error(`找不到访问令牌：${path.join(this.dataDir, 'api.token')}。请先启动「待办管理与便签」应用一次，它会自动生成。`)
    }
    const url = new URL(this.base + endpoint)
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
      }
    }
    const init = {
      method,
      headers: { 'X-Api-Token': this.token, 'Content-Type': 'application/json; charset=utf-8' },
      signal: AbortSignal.timeout(15000)
    }
    if (body !== undefined) init.body = JSON.stringify(body)

    let res
    try {
      res = await fetch(url, init)
    } catch (e) {
      throw new Error(`连不上应用（${this.base}）。请先双击「待办管理与便签」并保持它运行。原始错误：${e.message}`)
    }
    const text = await res.text()
    let json
    try { json = JSON.parse(text) } catch (e) { json = { raw: text } }
    if (!res.ok) throw new Error(`接口返回 ${res.status}：${json.error || text.slice(0, 200)}`)
    return json
  }

  health () { return this.request('GET', '/api/health') }
  listTodos (q = {}) { return this.request('GET', '/api/todos', { query: q }) }
  addTodo (b) { return this.request('POST', '/api/todos', { body: b }) }
  patchTodo (id, b) { return this.request('PATCH', `/api/todos/${encodeURIComponent(id)}`, { body: b }) }
  setStatus (id, action) { return this.request('POST', `/api/todos/${encodeURIComponent(id)}/${action}`) }
  deleteTodo (id) { return this.request('DELETE', `/api/todos/${encodeURIComponent(id)}`, { query: { confirm: 'true' } }) }
  listProjects (q = {}) { return this.request('GET', '/api/projects', { query: q }) }
  addProject (b) { return this.request('POST', '/api/projects', { body: b }) }
  patchProject (id, b) { return this.request('PATCH', `/api/projects/${encodeURIComponent(id)}`, { body: b }) }
  linkProject (projectId, todoId) { return this.request('POST', `/api/projects/${encodeURIComponent(projectId)}/link`, { body: { todoId } }) }
  listSchedules () { return this.request('GET', '/api/schedules') }
  addSchedule (b) { return this.request('POST', '/api/schedules', { body: b }) }
  dashboard (q = {}) { return this.request('GET', '/api/dashboard', { query: q }) }
  backup () { return this.request('POST', '/api/backup') }
}

module.exports = { ApiClient, resolveDataDir, readConfig, readToken, defaultDataDirs }

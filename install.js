#!/usr/bin/env node
'use strict'

/**
 * 一键安装器：把本 MCP 服务注册到本机已安装的 AI 客户端。
 *
 * 用法：
 *   node install.js                 诊断 + 打印所有可以粘贴的配置（不改任何文件）
 *   node install.js --yes           真的写入检测到的客户端配置（会先备份）
 *   node install.js --client print  只打印 JSON 片段
 *   node install.js --client hermes 用 hermes CLI 注册
 *   node install.js --verify        启动服务做一次自检（initialize + tools/list）
 */

const fs = require('fs')
const path = require('path')
const os = require('os')
const { spawn, spawnSync } = require('child_process')
const { ApiClient } = require('./lib/client')

const SERVER = path.join(__dirname, 'server.js')
const NAME = 'todo-notes'
const argv = process.argv.slice(2)
const flag = (n) => argv.includes('--' + n)
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d }
const YES = flag('yes')
const CLIENT = opt('client', '')

const c = (s, code) => `\u001b[${code}m${s}\u001b[0m`
const ok = (s) => console.log(c('✓ ' + s, 32))
const warn = (s) => console.log(c('! ' + s, 33))
const bad = (s) => console.log(c('✗ ' + s, 31))
const info = (s) => console.log('  ' + s)

// ── 1. 诊断环境 ───────────────────────────────────────────
async function diagnose () {
  console.log(c('\n[1/3] 检查应用与令牌', 1))
  const api = new ApiClient()
  info('数据目录: ' + api.dataDir)
  info('服务地址: ' + api.base)

  if (!api.token) {
    bad('没有找到 api.token')
    info('→ 请先双击「待办管理与便签」应用一次（它会自动生成令牌）')
    return null
  }
  ok('找到访问令牌（' + api.token.slice(0, 6) + '…）')

  try {
    const h = await api.health()
    ok(`应用在线：v${h.version} · 事项 ${h.counts.todos} / 项目 ${h.counts.projects} / 日程 ${h.counts.schedules}`)
    return api
  } catch (e) {
    bad('应用没有响应')
    info('→ ' + e.message)
    info('→ 应用必须正在运行（双击 exe 即可），接口随应用启动')
    return null
  }
}

// ── 2. 检测客户端 ─────────────────────────────────────────
function hermesOnPath () {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['hermes'], { encoding: 'utf8' })
  return r.status === 0 && (r.stdout || '').trim().length > 0
}

function clientTargets () {
  const home = os.homedir()
  const t = []
  if (process.platform === 'win32') {
    const appdata = process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
    t.push({ id: 'claude', name: 'Claude Desktop', file: path.join(appdata, 'Claude', 'claude_desktop_config.json'), key: 'mcpServers' })
  } else if (process.platform === 'darwin') {
    t.push({ id: 'claude', name: 'Claude Desktop', file: path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'), key: 'mcpServers' })
  }
  t.push({ id: 'cursor', name: 'Cursor', file: path.join(home, '.cursor', 'mcp.json'), key: 'mcpServers' })
  t.push({ id: 'vscode', name: 'VS Code (项目内 .vscode/mcp.json)', file: path.join(process.cwd(), '.vscode', 'mcp.json'), key: 'servers' })
  return t
}

function entry (key) {
  // Claude / Cursor 用 { command, args }；VS Code 用 { type: 'stdio', command, args }
  return key === 'servers'
    ? { type: 'stdio', command: 'node', args: [SERVER] }
    : { command: 'node', args: [SERVER] }
}

function mergedConfig (target, existing) {
  const base = existing && typeof existing === 'object' ? existing : {}
  const bucket = { ...(base[target.key] || {}) }
  bucket[NAME] = entry(target.key)
  return { ...base, [target.key]: bucket }
}

function writeClientConfig (target, dryRun) {
  const exists = fs.existsSync(target.file)
  const existing = exists ? (() => { try { return JSON.parse(fs.readFileSync(target.file, 'utf8')) } catch (e) { return null } })() : {}
  const merged = mergedConfig(target, existing)

  console.log(`\n  ${target.name}`)
  info('配置文件: ' + target.file)
  if (exists && existing === null) {
    warn('现有文件不是合法 JSON，跳过（请手工合并下面的片段）')
    return false
  }
  if (dryRun) {
    info('将写入: ' + JSON.stringify({ [target.key]: { [NAME]: entry(target.key) } }))
    return true
  }
  fs.mkdirSync(path.dirname(target.file), { recursive: true })
  if (exists) {
    const bak = target.file + '.bak-' + new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14)
    fs.copyFileSync(target.file, bak)
    info('已备份原配置 → ' + path.basename(bak))
  }
  fs.writeFileSync(target.file, JSON.stringify(merged, null, 2), 'utf8')
  ok('已写入')
  return true
}

function registerHermes (dryRun) {
  const args = ['mcp', 'add', NAME, '--command', 'node', '--args', SERVER]
  console.log('\n  Hermes')
  info('命令: hermes ' + args.join(' '))
  if (dryRun) return true
  // hermes mcp add 是交互式的（会问 "Enable all 14 tools?"），这里自动回答 Y
  const line = `hermes mcp add ${NAME} --command node --args "${SERVER}"`
  const r = spawnSync(line, { input: 'Y\n', encoding: 'utf8', shell: true, timeout: 120000 })
  const out = ((r.stdout || '') + (r.stderr || ''))
  if (r.status === 0 && /Saved .*todo-notes/.test(out)) { ok('已注册到 Hermes（14 个工具）'); return true }
  if (r.status === 0 && /Connected! Found/.test(out)) { ok('已注册到 Hermes'); return true }
  warn('注册失败，请手工执行上面的命令（出现提示时回答 Y）')
  if (out) info(out.split('\n').slice(-4).join('\n   '))
  return false
}

// ── 3. 自检 ───────────────────────────────────────────────
function verify () {
  return new Promise((resolve) => {
    console.log(c('\n[3/3] 启动服务自检', 1))
    const child = spawn(process.execPath, [SERVER], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => { child.kill(); resolve(false) }, 20000)

    child.stdout.on('data', d => {
      out += d.toString()
      if (out.includes('"tools"') && out.includes('todo_add')) {
        clearTimeout(timer)
        try {
          const line = out.split('\n').find(l => l.includes('"tools"'))
          const msg = JSON.parse(line)
          ok(`自检通过：发现 ${msg.result.tools.length} 个工具`)
        } catch (e) { ok('自检通过（工具列表已返回）') }
        child.kill()
        resolve(true)
      }
    })
    child.stderr.on('data', d => { err += d.toString() })
    child.on('error', () => { clearTimeout(timer); resolve(false) })

    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'installer', version: '1' } } }) + '\n')
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n')
  })
}

// ── main ──────────────────────────────────────────────────
;(async () => {
  const api = await diagnose()
  const dryRun = !YES

  console.log(c('\n[2/3] 注册到 AI 客户端' + (dryRun ? '（预览模式，不会改文件）' : ''), 1))

  const snippet = JSON.stringify({ mcpServers: { [NAME]: { command: 'node', args: [SERVER] } } }, null, 2)
  console.log('\n  —— 通用配置片段（任何 MCP 客户端都能用）——')
  console.log(c(snippet.split('\n').map(l => '  ' + l).join('\n'), 90))

  if (CLIENT && CLIENT !== 'print') {
    if (CLIENT === 'hermes') { registerHermes(dryRun) } else {
      const t = clientTargets().find(x => x.id === CLIENT)
      if (t) writeClientConfig(t, dryRun); else warn('未知客户端：' + CLIENT)
    }
  } else if (!CLIENT) {
    if (hermesOnPath()) registerHermes(dryRun)
    clientTargets().forEach(t => {
      if (fs.existsSync(path.dirname(t.file)) || flag('all')) writeClientConfig(t, dryRun)
    })
  }

  if (api) await verify()

  console.log(c('\n完成。', 1))
  if (dryRun) {
    console.log('以上是预览。确认无误后加 --yes 真的写入：')
    console.log('  node install.js --yes\n')
  } else {
    console.log('重启对应的 AI 客户端后，工具列表里会出现 ' + NAME + ' 的 14 个工具。\n')
  }
})().catch(e => { bad(e.message); process.exit(1) })

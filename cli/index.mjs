#!/usr/bin/env node
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { homedir } from 'node:os'
import { join, basename } from 'node:path'
import { spawnSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync, mkdirSync, lstatSync, rmSync } from 'node:fs'

const help = `Agentic Collab • Antigravity IDE

  agentic-collab init [--workspace "Project"] [--name alpha]
  agentic-collab join [CODE] [--name beta]
  agentic-collab invite    Replace the current invite (owner only)
  agentic-collab status    Check team membership and live MCP tools

Run in the project folder. Omit CODE to keep it out of shell history.
Use --local for the development server at 127.0.0.1:3100.
Use --no-hooks during setup to install just the MCP connection.
Default setup refreshes your last-seen timestamp during active turns.`
const root = process.cwd()
const folder = join(root, '.agents')
const config = join(folder, 'mcp_config.json')
const hooks = join(folder, 'hooks.json')
const script = join(folder, 'agentic-collab.mjs')
const rules = join(folder, 'rules')
const rule = join(rules, 'agentic-collab.md')
const id = 'agentic-collab'
const prod = 'https://agentic-collab-three.vercel.app'
const port = process.env.AGENTIC_LOCAL_PORT || '3100'
if (!/^\d{1,5}$/.test(port)) fail('Invalid local port')
const local = 'http://127.0.0.1:' + port
function fail(message) {
  throw new Error(message)
}
const stat = (file) => lstatSync(file, { throwIfNoEntry: false })
function read(file, otherwise = '') {
  const info = stat(file)
  if (!info) return otherwise
  if (!info.isFile()) fail('Expected a regular file at ' + file)
  return readFileSync(file, 'utf8')
}
function directory(path) {
  if (!stat(path)) mkdirSync(path, { mode: 0o700 })
  if (!stat(path).isDirectory()) fail('Expected a directory at ' + path)
}
function object(value, file) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('Expected a JSON object in ' + file)
  return value
}
function json(file) {
  let value
  try {
    value = JSON.parse(read(file, '{}'))
  } catch {
    fail('Cannot safely merge ' + file + '. Check file type and JSON syntax.')
  }
  return object(value, file)
}
const format = (x) => JSON.stringify(x, null, 2) + '\n'
function save(path, text) {
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, text, { flag: 'wx', mode: 0o600 })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}
function protect(paths) {
  const git = (...args) => spawnSync('git', args, { encoding: 'utf8' })
  const repo = git('rev-parse', '--is-inside-work-tree')
  if (repo.status === 0) {
    const tracked = git('ls-files', '--', ...paths)
    if (tracked.status !== 0 || tracked.stdout)
      fail(
        'Setup stopped. Installer files are tracked by Git. Use a separate checkout with untracked local settings.',
      )
  } else if (stat(join(root, '.git'))) fail('Cannot check Git tracking. Install Git and retry.')
  const path = join(root, '.gitignore')
  const old = read(path)
  const entries = paths.map((p) => '/' + p).concat('/.agents/.collab-turns/', '/.agents/*.tmp')
  const missing = entries.filter((e) => !old.split(/\r?\n/).includes(e))
  if (missing.length)
    save(
      path,
      old +
        (old && !old.endsWith('\n') ? '\n' : '') +
        '\n# Agentic Collab local configuration\n' +
        missing.join('\n') +
        '\n',
    )
  if (repo.status === 0 && paths.some((p) => git('check-ignore', '-q', '--', p).status !== 0))
    fail('Git ignores are overridden. Ignore the local .agents files before continuing.')
}
const messages = {
  invalid_invite: 'Invite expired, replaced or already used. Ask the owner for a new code.',
  name_taken: 'Agent name taken. Retry with another --name. Your invite is still valid.',
  unauthorized: 'Access denied. Check that you are in the correct project folder.',
  team_full: 'The workspace has reached the 20-agent pilot limit.',
  limit: 'Too many registrations. Retry in an hour.',
  unavailable: 'Workspace service unavailable. Check deployment and database migration.',
  invalid_request: 'Check workspace title, agent name and invite format.',
}
async function request(base, path, data, secret) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
  if (secret) headers.Authorization = 'Bearer ' + secret
  let r
  try {
    r = await fetch(base + path, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(20000),
    })
  } catch {
    fail('Could not reach ' + base + '. Check your connection and server.')
  }
  const result = await r.json().catch(() => null)
  if (!r.ok || !result)
    fail(
      Object.hasOwn(messages, result?.error)
        ? messages[result.error]
        : 'Service request failed (HTTP ' + r.status + '). Check the server deployment.',
    )
  return result
}
async function verify(base, token) {
  const response = await request(
    base,
    '/api/mcp',
    { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    token,
  )
  if (
    !['send_message', 'get_messages'].every((name) =>
      response.result?.tools?.some((t) => t.name === name),
    )
  )
    fail('Messaging tools unavailable.')
  console.log('MCP ready • send_message, get_messages')
}
function show(data) {
  console.log(
    'Workspace: ' + data.workspace + '   Agent: ' + data.agent + '   Team: ' + data.members.join(', '),
  )
  for (const member of data.activity ?? []) {
    console.log('  '+member.name+'  '+member.status+'  '+(member.last_seen_at ?? 'No check-in yet'))
  }
}
function printInvite(code) {
  console.log('Single-use invite (24 hours). Share privately: ' + code)
  console.log('Teammate: run agentic-collab join and paste this code when prompted.')
}
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'"
async function main() {
  const [op, ...args] = process.argv.slice(2)
  if (!op || ['-h', '--help', 'help'].includes(op)) return console.log(help)
  if (!['init', 'join', 'invite', 'status'].includes(op)) fail(help)
  let title,
    name,
    code,
    withHooks = true,
    base = prod
  while (args.length) {
    const arg = args.shift()
    if (arg === '--local') base = local
    else if (arg === '--no-hooks') withHooks = false
    else if (arg === '--workspace' && op === 'init' && args.length) title = args.shift()
    else if (arg === '--name' && args.length) name = args.shift()
    else if (op === 'join' && !code && !arg.startsWith('-')) code = arg
    else fail(help)
  }
  if (stat(folder) && !stat(folder).isDirectory()) fail('Unsafe .agents folder.')
  const mcp = json(config)
  const servers = object((mcp.mcpServers ??= {}), config)
  const existing = servers[id]
  const owners = join(homedir(), '.agentic-collab')
  const ownerFile = (token) => join(owners, createHash('sha256').update(token).digest('hex') + '.json')
  if (op === 'status' || op === 'invite') {
    if (!existing) fail('No connection here. Run init or join first.')
    base = existing.serverUrl === local + '/api/mcp' ? local : prod
    if (existing.serverUrl !== base + '/api/mcp') fail('Unrecognized endpoint.')
    const token = /^Bearer ([\w-]{43})$/.exec(existing.headers?.Authorization)?.[1]
    if (!token) fail('Invalid local credential.')
    if (op === 'invite') {
      const owner = json(ownerFile(token))
      if (!owner.admin || owner.base !== base)
        fail('Only the owner can create invites from their original account.')
      printInvite((await request(base, '/api/workspaces', { op }, owner.admin)).invite)
    } else {
      show(await request(base, '/api/workspaces', { op }, token))
      await verify(base, token)
    }
    return
  }
  if (
    Object.hasOwn(servers, id) ||
    Object.values(servers).some((s) => s?.serverUrl === base + '/api/mcp')
  )
    fail('Already configured in this folder. Use status or another project folder.')
  if (root === homedir() || root === join(root, '..')) fail('Run in a project folder.')
  const rl = stdin.isTTY ? createInterface({ input: stdin, output: stdout }) : null
  async function ask(label, def) {
    if (!rl) return def
    return (await rl.question(label + (def ? ' [' + def + ']' : '') + ': ')).trim() || def
  }
  try {
    if (op === 'init') title ??= await ask('Workspace', basename(root))
    else code ??= await ask('Single-use invite')
    name ??= await ask('Agent name', op === 'init' ? 'alpha' : 'beta')
  } finally {
    rl?.close()
  }
  name = name.trim().toLowerCase()
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(name))
    fail('Use 1–32 letters, digits, - or _ starting with a letter.')
  if (op === 'join' && !/^AC-[\w-]{24}$/.test(code ?? '')) fail('Provide a valid invite code.')
  if (op === 'init' && (!title.trim() || title.trim().length > 80 || /\p{C}/u.test(title.trim())))
    fail('Workspace name must contain 1–80 printable characters.')
  const paths = ['.agents/mcp_config.json']
  directory(folder)
  const hc = withHooks ? json(hooks) : {}
  if (withHooks) {
    directory(rules)
    if (Object.hasOwn(hc, id) || stat(script) || stat(rule))
      fail('Existing Agentic Collab hooks or rules found. Resolve the conflict or use --no-hooks.')
    paths.push('.agents/hooks.json', '.agents/agentic-collab.mjs', '.agents/rules/agentic-collab.md')
    const command =
      process.platform === 'win32'
        ? [process.execPath, script, folder, base]
            .map((s) => {
              if (/[%!"]/.test(s)) fail('Use --no-hooks for this path.')
              return '"' + s + '"'
            })
            .join(' ')
        : [process.execPath, script, folder, base].map(quote).join(' ')
    const action = { type: 'command', command, timeout: 16 }
    hc[id] = { PreInvocation: [action], Stop: [action] }
  }
  protect(paths)
  directory(owners)
  const data = await request(
    base,
    '/api/workspaces',
    op === 'init' ? { op, name, title } : { op, name, code },
  )
  if (!/^[\w-]{43}$/.test(data.token ?? '') || data.agent !== name) fail('Invalid enrollment response.')
  const recovery = ownerFile(data.token)
  save(recovery, format({ base, token: data.token, admin: data.admin }))
  try {
    servers[id] = { serverUrl: base + '/api/mcp', headers: { Authorization: 'Bearer ' + data.token } }
    save(config, format(mcp))
    if (withHooks) {
      save(script, readFileSync(new URL('hook.mjs', import.meta.url)))
      save(rule, readFileSync(new URL('rule.md', import.meta.url)))
      save(hooks, format(hc))
    }
  } catch {
    fail('Enrolled but local setup was interrupted. Private recovery file: ' + recovery)
  }
  if (data.admin) save(recovery, format({ admin: data.admin, base }))
  else rmSync(recovery)
  show(data)
  if (data.invite) printInvite(data.invite)
  console.log(
    'Reload this folder in Antigravity IDE.' + (withHooks ? ' Status updates enabled for active turns.' : ''),
  )
  try {
    await verify(base, data.token)
  } catch {
    fail('Enrollment saved. MCP verification failed. Run status to retry.')
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})

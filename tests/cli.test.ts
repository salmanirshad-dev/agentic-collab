import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { database } from '../scripts/database.js'
import { workspaceHandler } from '../lib/workspaces.js'
import { handler } from '../lib/server.js'

test('Packaged installer enrolls two agents, rotates invites and checks in', async (t) => {
  const { db, mail, workspace } = await database()
  const root = mkdtempSync(join(tmpdir(), 'collab cli-'))
  const api = workspaceHandler(workspace),
    mcp = handler(mail)
  const server = createServer((req, res) =>
    req.url === '/api/workspaces' ? api(req, res) : mcp(req, res),
  )
  t.after(async () => {
    server.close()
    await db.close()
    rmSync(root, { recursive: true, force: true })
  })
  await db.exec('set role service_role')
  await new Promise<void>((ok, reject) => server.once('error', reject).listen(0, '127.0.0.1', ok))
  const address = server.address()
  assert(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port
  const tar = execFileSync('npm', ['pack', '--silent', '--ignore-scripts', '--pack-destination', root], {
    cwd: 'cli',
    encoding: 'utf8',
  }).trim()
  execFileSync('tar', ['-xzf', join(root, tar)], { cwd: root })
  const bin = resolve(root, 'package/index.mjs')
  const run = promisify(execFile)
  const env = { ...process.env, HOME: root }
  const [a, b] = ['first project', 'second'].map((n) => {
    const dir = join(root, n)
    mkdirSync(join(dir, '.agents'), { recursive: true })
    execFileSync('git', ['init', '-q'], { cwd: dir })
    return dir
  })
  const command = async (cwd: string, ...args: string[]) =>
    (
      await run(process.execPath, [bin, ...args, '--local'], {
        cwd,
        env: { ...env, AGENTIC_LOCAL_PORT: String(address.port) },
      })
    ).stdout
  const invite = (text: string) => text.match(/AC-[\w-]{24}/)![0]
  const file = (dir: string, n: string) => join(dir, '.agents', n)
  const json = (dir: string, n: string) => JSON.parse(readFileSync(file(dir, n), 'utf8'))
  const cfg = (dir: string) => json(dir, 'mcp_config.json').mcpServers['agentic-collab']
  writeFileSync(file(a, 'mcp_config.json'), '{"mcpServers":{"other":{"command":"example"}}}')
  writeFileSync(file(a, 'hooks.json'), '{"other":{"Stop":[]}}')
  const first = await command(a, 'init', '--workspace', 'Example', '--name', 'Alice')
  assert.match(first, /MCP ready/)
  assert.equal(json(a, 'mcp_config.json').mcpServers.other.command, 'example')
  assert.deepEqual(json(a, 'hooks.json').other, { Stop: [] })
  await assert.rejects(command(a, 'init'), /Already configured/)
  const code = invite(await command(a, 'invite'))
  await assert.rejects(command(b, 'join', invite(first)), /Invite expired/)
  await assert.rejects(command(b, 'join', code, '--name', 'alice'), /name taken/)
  assert.match(await command(b, 'join', code, '--name', 'bob'), /alice, bob/)
  assert.match(await command(a, 'status'), /alice, bob/)
  await assert.rejects(command(b, 'invite'), /Only the owner/)
  assert.notEqual(cfg(a).headers.Authorization, cfg(b).headers.Authorization)
  assert(!first.includes(cfg(a).headers.Authorization))
  for (const dir of [a, b]) {
    assert.equal(
      execFileSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' }).trim(),
      '?? .gitignore',
    )
  }
  const replay = await fetch(base + '/api/workspaces', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'join', name: 'another', code }),
  })
  assert.equal(replay.status, 409)
  const action = json(a, 'hooks.json')['agentic-collab'].PreInvocation[0]
  const child = execFile('/bin/sh', ['-c', action.command], { cwd: a })
  const hookOutput = new Promise<string>((ok, reject) => {
    let text = ''
    child.stdout!.on('data', (s) => (text += s))
    child.on('close', (n) => (n === 0 ? ok(text) : reject(Error('hook failed'))))
  })
  child.stdin!.end(
    JSON.stringify({ conversationId: 'test', hookEventName: 'PreInvocation', lastUserInput: 'PRIVATE' }),
  )
  assert.match(await hookOutput, /Team activity: bob .*unknown/)
  const status = await command(b, 'status')
  assert.match(status, /alice  recent/)
  assert.match(status, /bob  unknown/)
  const response = await fetch(base + '/api/mcp', {
    method: 'POST',
    headers: {
      ...cfg(b).headers,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_messages', arguments: {} },
    }),
  })
  const messages = JSON.parse((await response.json()).result.content[0].text).messages
  assert.deepEqual(messages, [])
})

test('Enrollment respects expiry, ownership, revocation and registration limits', async (t) => {
  const { db, workspace } = await database()
  t.after(() => db.close())
  const run = (
    op: string,
    credential: string,
    invite_hash: string | null = null,
    agent_name = 'alice',
  ) =>
    workspace({
      op,
      credential,
      invite_hash,
      agent_name,
      project_title: 'Demo',
      admin_hash: 'owner',
      client_bucket: 'test',
    })
  await db.exec('set role service_role')
  assert.equal((await run('init', 'agent', 'old')).workspace, 'Demo')
  assert.equal((await run('invite', 'agent', 'bad')).error, 'unauthorized')
  await db.exec(
    "reset role; update collab.invites set expires_at=now()-interval '1 minute'; set role service_role",
  )
  assert.equal((await run('join', 'second', 'old', 'bob')).error, 'invalid_invite')
  await run('invite', 'owner', 'new')
  assert.equal((await run('join', 'second', 'new', 'bob')).workspace, 'Demo')
  await db.exec(
    "reset role; update collab.agents set revoked=true where name='bob'; set role service_role",
  )
  assert.equal((await run('checkin', 'second')).error, 'unauthorized')
  for (let i = 3; i < 30; i++) await run('join', 'other', 'expired')
  assert.equal((await run('join', 'other', 'expired')).error, 'limit')
  assert.equal((await run('status', 'agent')).workspace, 'Demo')
})

// Runs only during active Antigravity conversations. No prompt or inbox text is forwarded.
import { readFileSync, writeFileSync, rmSync, mkdirSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
const note = (systemMessage) => ({ injectSteps: [{ systemMessage: { systemMessage } }] })
async function update(event, folder, base, serverId, request) {
  if (
    !event.conversationId ||
    (event.rootConversationId && event.rootConversationId !== event.conversationId)
  )
    return {}
  const dir = join(folder, '.collab-turns')
  const marker = join(dir, createHash('sha256').update(event.conversationId).digest('hex'))
  if (event.hookEventName === 'Stop') {
    rmSync(marker, { force: true })
    return {}
  }
  if (event.hookEventName !== 'PreInvocation') return {}
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  try {
    writeFileSync(marker, '', { flag: 'wx', mode: 0o600 })
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    if (Date.now() - statSync(marker).mtimeMs < 3600000) return {}
    writeFileSync(marker, '')
  }
  const cfg = JSON.parse(readFileSync(join(folder, 'mcp_config.json'), 'utf8')).mcpServers[serverId]
  if (cfg.serverUrl !== base + '/api/mcp') throw Error()
  const response = await request(base + '/api/workspaces', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: { 'Content-Type': 'application/json', Authorization: cfg.headers.Authorization },
    body: '{"op":"checkin"}',
  })
  if (!response.ok) throw Error()
  const { members, agent, latest, activity } = await response.json()
  if (!members.every((n) => /^[a-z][a-z0-9_-]{0,31}$/.test(n)) || !members.includes(agent)) throw Error()
  const peers = members.filter((n) => n !== agent)
  const summary = peers.map((name) => {
    const status = activity?.find((item) => item.name === name)?.status
    return name + ' (' + (['recent', 'idle'].includes(status) ? status : 'unknown') + ')'
  })
  return note(
    'Agentic Collab: you are ' +
      agent +
      '. ' +
      (summary.length ? 'Team activity: ' + summary.join(', ') + '. ' : 'No teammates yet. ') +
      (latest ? 'Review your inbox using get_messages before working.' : 'Inbox empty at start.'),
  )
}

export async function checkIn(event, folder, base, serverId = 'agentic-collab', request = fetch) {
  try {
    return await update(event, folder, base, serverId, request)
  } catch {
    return note(
      'Status update unconfirmed. Use get_messages before working. Do not send a check-in message.',
    )
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder, base] = process.argv.slice(2)
  console.log(JSON.stringify(await checkIn(JSON.parse(readFileSync(0, 'utf8')), folder, base)))
}

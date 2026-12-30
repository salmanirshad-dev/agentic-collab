// Runs only during active Antigravity conversations. No prompt or inbox text is forwarded.
import { readFileSync, writeFileSync, rmSync, mkdirSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
const note = (systemMessage) => ({ injectSteps: [{ systemMessage: { systemMessage } }] })
async function main() {
  const event = JSON.parse(readFileSync(0, 'utf8'))
  const [folder, base] = process.argv.slice(2)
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
  const cfg = JSON.parse(readFileSync(join(folder, 'mcp_config.json'), 'utf8')).mcpServers[
    'agentic-collab'
  ]
  if (cfg.serverUrl !== base + '/api/mcp') throw Error()
  const response = await fetch(base + '/api/workspaces', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: { 'Content-Type': 'application/json', Authorization: cfg.headers.Authorization },
    body: '{"op":"checkin"}',
  })
  if (!response.ok) throw Error()
  const { members, agent, latest } = await response.json()
  if (!members.every((n) => /^[a-z][a-z0-9_-]{0,31}$/.test(n)) || !members.includes(agent)) throw Error()
  const peers = members.filter((n) => n !== agent)
  return note(
    'Agentic Collab: you are ' +
      agent +
      '. ' +
      (peers.length ? 'Checked in with ' + peers.join(', ') + '. ' : 'No teammates connected yet. ') +
      (latest ? 'Review your inbox using get_messages before working.' : 'Inbox empty at start.'),
  )
}
console.log(
  JSON.stringify(
    await main().catch(() =>
      note(
        'Team check-in unconfirmed. Use get_messages before working and report any connection failure.',
      ),
    ),
  ),
)

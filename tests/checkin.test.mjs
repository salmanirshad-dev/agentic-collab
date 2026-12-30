import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkIn } from '../cli/hook.mjs'

for (const agent of ['alpha', 'beta'])
  test(agent + ' refreshes status once per turn without sending prompts or messages', async (t) => {
    const folder = mkdtempSync(join(tmpdir(), 'checkin-'))
    t.after(() => rmSync(folder, { recursive: true, force: true }))
    const base = 'http://127.0.0.1:3100'
    const key = 'collab-' + agent
    writeFileSync(
      join(folder, 'mcp_config.json'),
      JSON.stringify({
        mcpServers: {
          [key]: { serverUrl: base + '/api/mcp', headers: { Authorization: 'mock' } },
        },
      }),
    )
    const calls = []
    const event = {
      conversationId: 'example',
      hookEventName: 'PreInvocation',
      invocationNum: 0,
      lastUserInput: 'PRIVATE',
    }
    const run = (overrides) =>
      checkIn({ ...event, ...overrides }, folder, base, key, async (url, options) => {
        calls.push([url, JSON.parse(options.body)])
        return Response.json({ members: ['alpha', 'beta'], agent, latest: '5', activity: [] })
      })
    await run({ rootConversationId: 'parent' })
    assert.equal(calls.length, 0)
    const output = await run({})
    assert.doesNotMatch(JSON.stringify([calls, output]), /PRIVATE/)
    assert.match(JSON.stringify(output), /get_messages/)
    await run({ invocationNum: 1 })
    await run({ invocationNum: 2 })
    assert.deepEqual(calls, [[base + '/api/workspaces', { op: 'checkin' }]])
    await run({ hookEventName: 'Stop' })
    await run({ invocationNum: 3 })
    assert.equal(calls.length, 2)
  })

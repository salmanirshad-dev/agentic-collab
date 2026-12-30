import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { burstLimit, readJson } from '../lib/http.js'
import { database } from '../scripts/database.js'

test('HTTP limits cover both parsed and streamed JSON, and return a retry interval', async (t) => {
  const allow = burstLimit(3)
  const server = createServer(async (req, res) => {
    if (!allow(req, res)) return
    const request = req.url === '/parsed' ? Object.assign(req, { body: { text: 'a'.repeat(100) } }) : req
    const body = await readJson(request, res, 32)
    if (body) res.writeHead(200).end()
  })
  t.after(() => {
    server.close()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  assert(addr && typeof addr !== 'string')
  const post = (path: string, body: string) =>
    fetch('http://127.0.0.1:' + addr.port + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })
  assert.equal((await post('/', '{}')).status, 200)
  assert.equal((await post('/parsed', '{}')).status, 413)
  assert.equal((await post('/', JSON.stringify({ text: 'a'.repeat(100) }))).status, 413)
  const retry = await post('/', '{}')
  assert.equal(retry.status, 429)
  assert(Number(retry.headers.get('retry-after')) > 0)
})

test('New databases use RLS and restrict both RPCs to the service role', async (t) => {
  const { db } = await database()
  t.after(() => db.close())
  const tables = await db.query<{ name: string; enabled: boolean }>(`
    select relname as name,relrowsecurity as enabled from pg_class
    where relnamespace='collab'::regnamespace and relkind='r'`)
  assert.equal(tables.rows.length, 5)
  assert(tables.rows.every((row) => row.enabled))
  const functions = await db.query<{ allowed: boolean }>(`
    select (has_function_privilege('service_role',oid,'execute') and
            not has_function_privilege('anon',oid,'execute') and
            not has_function_privilege('authenticated',oid,'execute')) as allowed
    from pg_proc where pronamespace='public'::regnamespace and proname in ('collab_mail','collab_workspace')`)
  assert.equal(functions.rows.length, 2)
  assert(functions.rows.every((row) => row.allowed))
})

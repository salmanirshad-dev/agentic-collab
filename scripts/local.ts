import { createServer } from 'node:http'
import { workspaceHandler } from '../lib/workspaces.js'
import { existsSync, readFileSync } from 'node:fs'
import { handler } from '../lib/server.js'
import { database } from './database.js'
const seed = '.private/local/agents.sql'
const { db, mail, workspace } = await database('.private/postgres')
if (existsSync(seed)) await db.exec(readFileSync(seed, 'utf8'))
// Startup cleanup runs in the migration. No background process when the demo is off.
setInterval(() => {
  db.query('select collab.purge_expired_messages()').catch(() => console.error('Daily message cleanup failed'))
}, 24 * 60 * 60 * 1000).unref()
const enroll = workspaceHandler(workspace)
const mcp = handler(mail)
createServer((req, res) => {
  if (req.url === '/api/workspaces' && req.headers.host === '127.0.0.1:3100') return enroll(req, res)
  if (req.url === '/api/mcp' && req.headers.host === '127.0.0.1:3100') return mcp(req, res)
  res.writeHead(404).end()
}).listen(3100, '127.0.0.1', () => console.log('Listening at http://127.0.0.1:3100/api/mcp'))

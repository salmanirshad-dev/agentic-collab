import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { digest } from './server.js'

const name = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/)
const input = z.discriminatedUnion('op', [
  z
    .object({
      op: z.literal('init'),
      name,
      title: z
        .string()
        .trim()
        .min(1)
        .max(80)
        .regex(/^[^\p{C}]+$/u),
    })
    .strict(),
  z.object({ op: z.literal('join'), name, code: z.string().regex(/^AC-[\w-]{24}$/) }).strict(),
  z.object({ op: z.enum(['status', 'invite', 'checkin']) }).strict(),
])
export type Params = Record<string, string | null>
type Rpc = (
  params: Params,
) => Promise<{ error?: string; workspace?: string; members?: string[]; agent?: string }>
export function workspaceHandler(rpc: Rpc) {
  return async (req: IncomingMessage & { body?: unknown }, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json')
    const reply = (status: number, value: unknown) => {
      res.writeHead(status).end(JSON.stringify(value))
    }
    if (req.method !== 'POST') return reply(405, { error: 'post_only' })
    if (
      req.headers.origin !== undefined ||
      req.headers['content-type']?.split(';')[0] !== 'application/json'
    )
      return reply(403, { error: 'invalid_request' })
    let body = req.body
    if (body === undefined) {
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 2048) return reply(413, { error: 'too_large' })
      }
      body = raw
    }
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body)
      } catch {
        return reply(400, { error: 'invalid_request' })
      }
    }
    const parsed = input.safeParse(body)
    if (!parsed.success) return reply(400, { error: 'invalid_request' })
    const data = parsed.data,
      op = data.op
    const token = op === 'init' || op === 'join' ? randomBytes(32).toString('base64url') : undefined
    const auth = token ?? /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1]
    if (!auth) return reply(401, { error: 'unauthorized' })
    const admin = op === 'init' ? randomBytes(32).toString('base64url') : undefined
    const invite =
      op === 'invite' || op === 'init' ? 'AC-' + randomBytes(18).toString('base64url') : undefined
    const code = op === 'join' ? data.code : invite
    const ip = process.env.VERCEL
      ? String(req.headers['x-vercel-forwarded-for'] ?? req.headers['x-real-ip'] ?? 'unknown')
      : req.socket.remoteAddress
    try {
      const result = await rpc({
        op,
        credential: digest(auth),
        agent_name: 'name' in data ? data.name : null,
        project_title: op === 'init' ? data.title : null,
        invite_hash: code ? digest(code) : null,
        admin_hash: admin ? digest(admin) : null,
        client_bucket: digest(ip ?? 'local'),
      })
      if (result.error)
        return reply(
          result.error === 'limit' ? 429 : result.error === 'unauthorized' ? 401 : 409,
          result,
        )
      if (!result.workspace) throw Error()
      return reply(200, { ...result, token, admin, invite })
    } catch {
      return reply(503, { error: 'unavailable' })
    }
  }
}

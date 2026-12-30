import type { IncomingMessage, ServerResponse } from 'node:http'
import { isIP } from 'node:net'

type Request = IncomingMessage & { body?: unknown }
export function clientAddress(req: IncomingMessage) {
  const ip = process.env.VERCEL
    ? (req.headers['x-vercel-forwarded-for'] ?? req.headers['x-real-ip'])
    : req.socket.remoteAddress
  return typeof ip === 'string' && isIP(ip) ? ip : 'unknown'
}

// Best-effort burst control per warm instance. Database enrollment quotas apply separately.
export function burstLimit(max: number) {
  const windowMs = 60000
  const counts = new Map<string, number>()
  let reset = Date.now() + windowMs
  return (req: IncomingMessage, res: ServerResponse) => {
    const now = Date.now()
    if (now >= reset) {
      counts.clear()
      reset = now + windowMs
    }
    const id = clientAddress(req)
    const count = counts.get(id) ?? 0
    if (count >= max || (count === 0 && counts.size >= 10000)) {
      res.setHeader('Retry-After', String(Math.ceil((reset - now) / 1000)))
      res.writeHead(429).end()
      return false
    }
    counts.set(id, count + 1)
    return true
  }
}

export async function readJson(req: Request, res: ServerResponse, limit: number) {
  function reject(status: number) {
    res.writeHead(status).end()
    return undefined
  }
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
    return reject(415)
  if (Number(req.headers['content-length']) > limit) return reject(413)
  try {
    // Hosting runtimes may have parsed the body before invoking the function.
    let data = req.body
    if (data === undefined) {
      let size = 0
      const chunks: Buffer[] = []
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        const buf = Buffer.from(chunk)
        size += buf.length
        if (size > limit) {
          req.resume()
          return reject(413)
        }
        chunks.push(buf)
      }
      data = Buffer.concat(chunks).toString('utf8')
    }
    if (Buffer.isBuffer(data)) data = data.toString('utf8')
    const raw = typeof data === 'string' ? data : JSON.stringify(data)
    if (Buffer.byteLength(raw) > limit) return reject(413)
    const body = JSON.parse(raw)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reject(400)
    return body
  } catch {
    return reject(400)
  }
}

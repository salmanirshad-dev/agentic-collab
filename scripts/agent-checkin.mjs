// Compatibility entry point for the original Alpha/Beta workspace hooks.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { checkIn } from '../cli/hook.mjs'

export const endpoint = 'https://agentic-collab-three.vercel.app/api/mcp'

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , agent, folder] = process.argv
  if (!['alpha', 'beta'].includes(agent)) throw Error('Invalid identity')
  const event = JSON.parse(readFileSync(0, 'utf8'))
  console.log(JSON.stringify(await checkIn(event, folder, new URL(endpoint).origin, 'collab-' + agent)))
}

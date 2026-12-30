import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import type { Mail } from '../lib/server.js'

export async function database(path?: string) {
  const db = new PGlite(path)
  if (!(await db.query("select 1 from pg_namespace where nspname='collab'")).rows.length) {
    await db.exec('create role anon; create role authenticated; create role service_role;')
    await db.exec(readFileSync('supabase/migrations/202612300001_mailbox.sql', 'utf8'))
  }
  const mail: Mail = async (token, op, to, body, after = '0') => {
    const query = await db.query<{ response: Awaited<ReturnType<Mail>> }>(
      'select public.collab_mail($1,$2,$3,$4,$5) as response',
      [token, op, to ?? null, body ?? null, after],
    )
    return query.rows[0].response
  }
  await db.exec(readFileSync('supabase/migrations/202612300002_workspaces.sql', 'utf8'))
  await db.exec("set collab.local_timer='on'")
  await db.exec(readFileSync('supabase/migrations/202612300003_retention_activity.sql', 'utf8'))
  const workspace = async (args: Record<string, string | null>) => {
    const keys = [
      'op',
      'credential',
      'agent_name',
      'project_title',
      'invite_hash',
      'admin_hash',
      'client_bucket',
    ]
    const query = await db.query<{ response: { workspace?: string; error?: string } }>(
      'select public.collab_workspace($1,$2,$3,$4,$5,$6,$7) as response',
      keys.map((k) => args[k]),
    )
    return query.rows[0].response
  }
  return { db, mail, workspace }
}

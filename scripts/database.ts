import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import type { Mail } from '../lib/server.js'

export async function database(path?: string) {
  const db = new PGlite(path)
  if (!(await db.query("select 1 from pg_namespace where nspname='collab'")).rows.length) {
    await db.exec('create role anon; create role authenticated; create role service_role;')
    await db.exec(readFileSync('supabase/migrations/202612300001_mailbox.sql','utf8'))
  }
  const mail: Mail = async (token,op,to,body,after='0') => {
    const query = await db.query<{response:Awaited<ReturnType<Mail>>}>(
      'select public.collab_mail($1,$2,$3,$4,$5) as response',[token,op,to??null,body??null,after])
    return query.rows[0].response
  }
  return {db,mail}
}

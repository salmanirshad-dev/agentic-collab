import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { database } from '../scripts/database.js'

test('Inbox, status, and purge use the same 168-hour cutoff across workspaces', async (t) => {
  const { db, mail, workspace } = await database()
  t.after(() => db.close())
  // Freeze PostgreSQL now() in this transaction so the exact boundary is testable.
  await db.exec(`begin;
    insert into collab.agents(workspace,name,token_hash)
      select gen_random_uuid(),n,n from (values ('alpha'),('beta')) v(n);
    insert into collab.messages(workspace,sender,recipient,body,sent_at)
      select workspace,name,name,'unread',now()-interval '8 days' from collab.agents;
    insert into collab.messages(workspace,sender,recipient,body,sent_at)
      select workspace,name,name,'at cutoff',now()-interval '168 hours' from collab.agents;
    insert into collab.messages(workspace,sender,recipient,body,sent_at)
      select workspace,name,name,'keep',now()-interval '168 hours'+interval '1 second'
      from collab.agents where name='alpha';
    set local role service_role;`)
  const a = await mail('alpha', 'read')
  assert.equal(a?.messages?.length, 1)
  assert.equal((a?.messages?.[0] as { body: string }).body, 'keep')
  assert.deepEqual((await mail('beta', 'read'))?.messages, [])
  const status = await workspace({ op: 'status', credential: 'beta' })
  assert.equal((status as { latest?: string | null }).latest, null)
  await db.exec('reset role')
  const purge = async () =>
    (await db.query<{ n: number }>('select collab.purge_expired_messages()::int as n')).rows[0].n
  assert.equal(await purge(), 4)
  assert.equal(await purge(), 0)
  assert.deepEqual((await db.query('select body from collab.messages')).rows, [{ body: 'keep' }])
  await db.exec('commit')
})

test('Status refresh is scoped, does not enqueue messages, and handles older workspaces', async (t) => {
  const { db, mail, workspace } = await database()
  t.after(() => db.close())
  await db.exec(`
    insert into collab.agents(workspace,name,token_hash)
      select gen_random_uuid(),'alpha','a';
    insert into collab.agents(workspace,name,token_hash,last_seen_at)
      select workspace,'beta','b',now()-interval '20 minutes' from collab.agents;
    insert into collab.agents(workspace,name,token_hash)
      select gen_random_uuid(),'alpha','other';
    set role service_role;`)
  for (let i = 0; i < 4; i++)
    assert.equal((await workspace({ op: 'checkin', credential: 'a' })).workspace, 'Pilot')
  const activity = (await mail('b', 'activity'))?.activity as {
    name: string
    status: string
    last_seen_at: string | null
  }[]
  assert.deepEqual(
    activity.map((a) => [a.name, a.status]),
    [
      ['alpha', 'recent'],
      ['beta', 'idle'],
    ],
  )
  assert.ok(activity[0].last_seen_at)
  assert.deepEqual((await mail('other', 'activity'))?.activity, [
    { name: 'alpha', status: 'unknown', last_seen_at: null },
  ])
  await db.exec(
    "reset role; update collab.agents set revoked=true where token_hash='a'; set role service_role",
  )
  assert.equal((await workspace({ op: 'checkin', credential: 'a' })).error, 'unauthorized')
  assert.equal((await mail('b', 'activity'))?.activity?.length, 1)
  await db.exec('reset role')
  assert.deepEqual((await db.query('select count(*)::int as n from collab.messages')).rows, [{ n: 0 }])
  assert.deepEqual((await db.query('select count(*)::int as n from collab.agents')).rows, [{ n: 3 }])
})

test('Running the migration again preserves recent messages and removes expired ones', async (t) => {
  const { db, mail } = await database()
  t.after(() => db.close())
  await db.exec(`
    insert into collab.agents(workspace,name,token_hash) values(gen_random_uuid(),'alpha','a');
    insert into collab.messages(workspace,sender,recipient,body,sent_at)
      select workspace,name,name,'old',now()-interval '9 days' from collab.agents;`)
  await mail('a', 'send', 'alpha', 'new')
  await db.exec(readFileSync('supabase/migrations/202612300003_retention_activity.sql', 'utf8'))
  assert.deepEqual((await db.query('select body from collab.messages')).rows, [{ body: 'new' }])
})

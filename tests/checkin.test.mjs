import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkIn } from '../scripts/agent-checkin.mjs'
for (const agent of ['alpha','beta']) test(agent+' checks once per turn, never forwards prompt or inbox content',async t=>{
  const folder = mkdtempSync(join(tmpdir(),'checkin-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const calls=[]
  const event={conversationId:'example',hookEventName:'PreInvocation',invocationNum:0,lastUserInput:'PRIVATE'}
  const run=overrides=>checkIn({...event,...overrides},agent,folder,async (tool,args)=>{
    calls.push([tool,args])
    return tool==='get_messages'?{messages:[{body:'PRIVATE'}]}:{id:'7'}
  })
  await run({rootConversationId:'parent'})
  assert.equal(calls.length,0)
  const output=await run({})
  assert.doesNotMatch(JSON.stringify([calls,output]),/PRIVATE/)
  assert.equal(calls[1][1].to,agent==='alpha'?'beta':'alpha')
  await run({invocationNum:1})
  await run({invocationNum:2})
  assert.deepEqual(calls.map(c=>c[0]),['get_messages','send_message'])
  await run({hookEventName:'Stop'})
  await run({invocationNum:3})
  assert.equal(calls.length,4)
})

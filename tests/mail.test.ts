import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {randomBytes,randomUUID} from 'node:crypto'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {database} from '../scripts/database.js'
import {handler,digest} from '../lib/server.js'

test('Two MCP clients exchange persistent messages across sessions',async t=>{
  const {db,mail}=await database()
  const server=createServer(handler(mail))
  const clients:Client[]=[]
  t.after(async()=>{
    for(const c of clients) await c.close()
    server.close()
    await db.close()
  })
  const workspace=randomUUID()
  async function issue(name:string,id=workspace){
    const token=randomBytes(32).toString('base64url')
    await db.query('insert into collab.agents(workspace,name,token_hash) values($1,$2,$3)',[id,name,digest(token)])
    return token
  }
  const alpha=await issue('alpha'), beta=await issue('beta'),other=await issue('beta',randomUUID())
  await db.exec('set role service_role')
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
  const address=server.address()
  assert(address && typeof address==='object')
  const url=new URL('http://127.0.0.1:'+address.port+'/api/mcp')
  async function connect(token:string){
    const client=new Client({name:'test',version:'1'})
    clients.push(client)
    await client.connect(new StreamableHTTPClientTransport(url,{
      requestInit:{headers:{Authorization:'Bearer '+token}}
    }))
    return client
  }
  async function call(client:Client,name:string,args={}){
    const result=await client.callTool({name,arguments:args})
    assert(!result.isError,JSON.stringify(result.content))
    return JSON.parse((result.content as {text:string}[])[0].text)
  }
  assert.equal((await fetch(url,{method:'POST'})).status,401)
  await assert.rejects(connect(randomBytes(32).toString('base64url')),{code:401})
  const a=await connect(alpha)
  assert.deepEqual((await a.listTools()).tools.map(x=>x.name).sort(),['get_agent_activity','get_messages','send_message'])
  await (await connect(beta)).close()
  const {id}=await call(a,'send_message',{to:'beta',body:'Ready?'})
  assert.deepEqual((await call(a,'get_messages')).messages,[])
  const outsider=await connect(other)
  assert.deepEqual((await call(outsider,'get_messages')).messages,[])
  assert.deepEqual((await call(outsider,'get_agent_activity')).activity,[
    {name:'beta',last_seen_at:null,status:'unknown'}
  ])
  assert.equal((await outsider.callTool({name:'send_message',arguments:{to:'alpha',body:'hello'}})).isError,true)
  const b=await connect(beta)
  const inbox=await call(b,'get_messages')
  assert.equal(inbox.messages[0].sender,'alpha')
  assert.equal(inbox.messages[0].body,'Ready?')
  assert.equal(inbox.messages[0].id,id)
  assert.deepEqual(await call(b,'get_messages'),inbox)
  assert.deepEqual((await call(b,'get_messages',{after:id})).messages,[])
  await call(b,'send_message',{to:'alpha',body:'Yes'})
  assert.equal((await call(a,'get_messages')).messages[0].body,'Yes')
  await db.exec("reset role; update collab.agents set revoked=true where name='alpha'; set role service_role")
  await assert.rejects(a.listTools(),{code:401})
})

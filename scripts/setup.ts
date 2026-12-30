import { randomBytes,randomUUID } from 'node:crypto'
import { mkdirSync,writeFileSync } from 'node:fs'
import { digest } from '../lib/server.js'

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:3100')
const local = url.origin==='http://127.0.0.1:3100'
if (!local && url.protocol!=='https:') throw Error('Remote deployments require HTTPS')
const folder = '.private/'+(local?'local':'remote')
mkdirSync(folder,{recursive:true,mode:0o700})
function save(name:string,text:string) {
  writeFileSync(folder+'/'+name,text,{mode:0o600,flag:'wx'})
}
const workspace=randomUUID()
const rows=['alpha','beta'].map(name=>{
  const token=randomBytes(32).toString('base64url')
  save(name+'.json',JSON.stringify({mcpServers:{collab:{
    serverUrl:url.origin+'/api/mcp',headers:{Authorization:'Bearer '+token}
  }}},null,2))
  return "('"+workspace+"','"+name+"','"+digest(token)+"')"
})
save('agents.sql','insert into collab.agents(workspace,name,token_hash) values '+rows.join(',')+' on conflict do nothing;')
console.log('Created private configs and agents.sql in '+folder)

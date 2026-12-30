import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {handler} from '../lib/server.js'
import {database} from './database.js'
const seed = readFileSync('.private/local/agents.sql','utf8')
const {db,mail}=await database('.private/postgres')
await db.exec(seed)
const mcp=handler(mail)
createServer((req,res)=>{
  if(req.url==='/api/mcp' && req.headers.host==='127.0.0.1:3100') return mcp(req,res)
  res.writeHead(404).end()
}).listen(3100,'127.0.0.1',()=>console.log('Listening at http://127.0.0.1:3100/api/mcp'))

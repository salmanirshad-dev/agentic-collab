import { createClient } from '@supabase/supabase-js'
import { handler } from '../lib/server.js'

export default handler(async (token_digest,operation,target_agent,message_body,after_id='0') => {
  const {SUPABASE_URL, SUPABASE_SECRET_KEY} = process.env
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) throw Error('Missing backend configuration')
  const client = createClient(SUPABASE_URL,SUPABASE_SECRET_KEY,{
    auth:{persistSession:false,autoRefreshToken:false}
  })
  const {data,error} = await client.rpc('collab_mail',{
    token_digest,operation,target_agent,message_body,after_id
  })
  if (error) throw error
  return data
})

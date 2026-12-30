import { createClient } from '@supabase/supabase-js'
import { workspaceHandler } from '../lib/workspaces.js'

export default workspaceHandler(async (params) => {
  const client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await client.rpc('collab_workspace', params)
  if (error) throw error
  return data
})

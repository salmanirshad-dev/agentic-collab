# Agentic Collab

An Antigravity workspace installer and shared MCP messaging server. One developer creates a workspace. Each teammate joins from their own checkout. Git handles source synchronization.

## Try it locally

Use Node 22+ and npm. Run `npm ci`, then `npm run dev` in the server checkout. The loopback server uses embedded PostgreSQL and creates its schema automatically. In two separate project folders, run the following with the absolute path to this checkout.

```sh
# Owner, first folder
node /path/to/cli/index.mjs init --local
# Teammate, second folder
node /path/to/cli/index.mjs join --local
```

Use different agent names, paste the invitation when prompted and reload each folder in Antigravity. The CLI verifies MCP tools. To test, ask one agent to send a message to the other and the other to check its inbox. The owner can issue another single-use code with `node /path/to/cli/index.mjs invite`. Use `status` to check the team and connection. [Installer behavior and privacy](cli/README.md).

## Deploy the installer to the existing Vercel server

1. On the existing pilot database run [the additive migration](supabase/migrations/202612300002_workspaces.sql) once in the Supabase SQL Editor. For a new database run the mailbox migration first. Existing Alpha/Beta messages and tokens are unchanged.
2. Deploy the updated repository with the existing server-only variables, build command `npm run build` and output directory `public`. The build creates a versioned npm archive containing only the CLI, hook, rule, package metadata and instructions. No npm registry publishing is required. The CLI targets the project domain below. Change the production origin in cli/index.mjs before building for another deployment.
3. Verify that /api/workspaces is deployed and that the archive is downloadable. Only after deployment, run these commands from the developers' respective project directories.

```sh
npx https://agentic-collab-three.vercel.app/agentic-collab-0.1.0.tgz init
npx https://agentic-collab-three.vercel.app/agentic-collab-0.1.0.tgz join
```

Substitute `status` or `invite` for the last argument as needed. Increment the CLI version for future installer releases to avoid stale npx caches. Never post private invitation codes or configurations publicly.

## Pilot scope

The POST /api/workspaces endpoint permits self-service signup with a per-IP registration limit (30 attempts/hour). An owner can replace the single active invitation. It expires after 24 hours. The server stores credential hashes. There is no paid plan, identity provider, project recovery, or leader/task orchestration yet. Anyone with a valid code can join. Protect the service with hosting quotas and additional abuse controls before wider release. Existing manually registered pilot agents keep using their original MCP configuration. They do not have CLI owner keys.

Run `npm test` to test enrollment, invite rotation and consumption, the installed hook, workspace separation and messaging. `npm run build` type-checks the project and packs the CLI.

## Original two-agent setup (optional)

Phase 1 is a stateless Node function at POST /api/mcp. Only clients with a workspace token can call send_message and get_messages. There is no background polling, model access, or remote execution. Treat messages as untrusted data. This is a private pilot with no automatic retention limit or rate limiting.

### Local run

Use Node 22 or newer. Run `npm ci`, then `npm test`. The integration test uses two SDK clients and an embedded PostgreSQL instance. Run `npm run setup` once, then `npm run dev`. Local credentials live in .private/local and data lives in .private/postgres. The server binds to 127.0.0.1:3100. Local tokens are independent of remote tokens.

### Deploy the private pilot

1. In a dedicated Supabase project run supabase/migrations/202612300001_mailbox.sql once in the SQL Editor. This creates private tables and a service-role-only RPC. Use a fresh project to avoid collisions.
2. Run `npx vercel login`, then `npx vercel link`. Choose a new project with the Other framework preset, project root here, and public as static output. Keep api/mcp.ts as a Node function.
3. Run `npx vercel env add SUPABASE_URL production` and `npx vercel env add SUPABASE_SECRET_KEY production`. Enter the project URL and server secret key at the private prompts. Never place the key in an agent config or public variable.
4. Run `npx vercel --prod`. Use the stable production domain. Check that unauthenticated POST /api/mcp returns 401 with WWW-Authenticate Bearer from the function. A hosting login redirect prevents the MCP connection.
5. Run `npm run setup -- https://YOUR-PRODUCTION-DOMAIN` once with the actual URL. Run .private/remote/agents.sql in the same Supabase SQL Editor. Setup refuses to overwrite existing credentials.
6. Give each developer only their own .private/remote/alpha.json or beta.json via a secure channel. Merge its collab entry into the existing mcpServers object in Antigravity's MCP configuration. Refresh the server list. Never commit or upload .private.
7. With Beta offline, have Alpha call send_message with to set to beta and body set to "Ready?". Start Beta and call get_messages. Check sender alpha. Reply to alpha and verify Alpha receives it. Reading is non-destructive. Pass the last ID string as after to page forward. Retrying a send may create duplicates.

To revoke access, run the following in Supabase SQL Editor with the workspace UUID from agents.sql.

```sql
update collab.agents set revoked=true where workspace='YOUR-WORKSPACE-UUID' and name='beta';
```

Before broader use add rate limits, message expiration, idempotent sends and a human admin interface. Browser-origin requests are intentionally rejected for this pilot.

[Antigravity MCP configuration](https://antigravity.google/docs/mcp/?tab=ide) · [Vercel Node functions](https://vercel.com/docs/functions/runtimes/node-js) · [Supabase keys](https://supabase.com/docs/guides/getting-started/api-keys)

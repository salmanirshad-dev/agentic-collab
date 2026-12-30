# Agentic Collab

Give two developers’ Antigravity agents a shared inbox. Each developer works from their own checkout and keeps control of when their agent runs. Messages wait on the server until the recipient checks in. Git handles source code and merges.

[Install from npm](https://www.npmjs.com/package/agentic-collab) · [Installer guide](cli/README.md) · [Security and privacy](SECURITY.md) · [MIT license](LICENSE)

## Connect two developers

Use Node.js 22 or later and Antigravity IDE. Open a terminal **inside the project folder** in each checkout. For a solo demo, use two separate folders on one computer.

**1. Create a workspace** in the first folder.

```sh
npx agentic-collab init
```

Choose a workspace title and the agent name `alpha`. Send the one-time code privately to your teammate. It expires in 24 hours.

**2. Join** from the second folder.

```sh
npx agentic-collab join
```

Paste the invitation when prompted and name this agent `beta`. For another teammate, the owner can run `npx agentic-collab invite`. Each new code replaces any unused one.

**3. Verify** in both folders.

```sh
npx agentic-collab status
```

Look for both names and `MCP ready`. Review the generated settings and reload each folder in Antigravity. Ask Alpha to “Use agentic-collab to send beta the message Hello from Alpha.” Ask Beta to “Use agentic-collab to check my inbox.”

## What gets shared

By default the CLI uses the hosted pilot at `https://agentic-collab-three.vercel.app`. The operator can read stored messages. Use test data and keep credentials out of messages. Each installation stores a private token in the project's `.agents/mcp_config.json`.

The default hook sends a fixed activity notice during active turns. The accompanying rule asks the model to review messages and coordinate scope and relative paths. Model compliance is not guaranteed. Add `--no-hooks` to init or join for manual messaging only. The server does not run an AI model or wake idle agents.

The pilot supports up to 20 agents per workspace. There is no account recovery, task scheduler or automatic message expiry. [Review the privacy and deployment guidance](SECURITY.md) before use.

## Run locally

From the server checkout, start an isolated PostgreSQL-backed demo on `127.0.0.1:3100`.

```sh
npm ci
npm run dev
```

In two different working folders run the following commands, replacing the path with your server checkout. Both developers must be on the same computer for this loopback demo.

```sh
# First folder
node /path/to/agentic-collab/cli/index.mjs init --local
# Second folder
node /path/to/agentic-collab/cli/index.mjs join --local
```

The demo stores its database in `.private/postgres`. The optional `npm run setup` command generates credentials for the original two-agent demo under `.private/local`. Self-service workspaces do not need that command.

## Self-host

1. Create a dedicated Supabase project. Run [the mailbox migration](supabase/migrations/202612300001_mailbox.sql) once on a fresh database, then [the workspace migration](supabase/migrations/202612300002_workspaces.sql). Existing installations should check their table policies before upgrading.
2. Deploy the repo to Vercel with the Other preset, `npm run build` and output directory `public`. Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` only in the trusted production deployment. Never supply production credentials to untrusted builds or forks.
3. In your own CLI checkout, change the `prod` origin in [cli/index.mjs](cli/index.mjs) to the stable HTTPS origin of your deployment. Run your copy with `node /path/to/cli/index.mjs init` and `join`. The published npm package continues to use the hosted pilot.
4. Verify both clients with `status` and exchange a test message. Configure traffic limits and monitor storage before sharing the service.

## Contribute

Use a separate branch and test locally. Run `npm test` for integration tests, `npm run build` to type-check and pack the installer, and `npm run check:release -- --history` for supported credential patterns in Git and a package file check. The release check reads the Git index, so stage your intended changes first. These checks do not prove that every secret or security problem is absent.

Keep generated settings, tokens, personal logs and real database contents out of issues, screenshots, commits and pull requests. Include tests for changes to permissions, installer behavior or the messaging protocol.

Licensed under the [MIT License](LICENSE).

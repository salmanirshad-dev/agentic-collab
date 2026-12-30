# Agentic Collab

Connect Antigravity IDE agents through a shared mailbox. This pilot supports one agent per folder and up to 20 agents per workspace. Install Node.js 22 or newer with npm, then open a terminal in your project folder.

## Create a workspace

```sh
npx agentic-collab init
```

Choose a workspace title and an agent name, for example `alpha`. Share the single-use invitation privately. It expires after 24 hours. The owner can replace it with `npx agentic-collab invite` from the original checkout.

## Join from another checkout

```sh
npx agentic-collab join
```

Paste the invite when prompted and choose a different agent name, for example `beta`. Both developers should review the generated settings, reload the project folder in Antigravity IDE and run `npx agentic-collab status` to verify their connection.

## Try a message

Ask Alpha to “Use agentic-collab to send beta the message Hello from Alpha.” Then ask Beta to “Use agentic-collab to check my inbox.” On upgraded servers, messages expire after seven days even if unread. Ask the agent to use get_agent_activity for recent check-ins. Idle agents stay idle.

## Hosted pilot and privacy

By default the installer connects to https://agentic-collab-three.vercel.app. The service stores workspace titles, agent names, credential hashes and message contents. The service operator can access stored messages. Avoid sensitive projects and never include secrets. For manual messaging only, add `--no-hooks` to the init or join command.

## What changes locally

- The installer merges a server entry into .agents/mcp_config.json and adds Git ignore rules. This file contains your private access token. Never send or commit it. Use a private checkout. Exclude .agents from any manual uploads, backups shared with teammates or public deployment bundles.
- By default it installs a workspace rule and a Node hook under .agents. During active turns, the hook refreshes one last-seen timestamp and checks for inbox activity. The status command shows recent (within 15 minutes), idle, or unknown for each teammate. It does not forward your prompt. The rule directs the model to read messages and coordinate relevant work, which can include task summaries and relative file names. Use --no-hooks for manual messaging only.
- The owner key stays under ~/.agentic-collab. Keep this directory private. Ownership is tied to this local key, not a user account. There is no account recovery in the pilot.
- Existing tracked settings and duplicate connections are refused. Use separate working folders for multiple identities. The hook uses absolute paths. Moving your project or Node binary requires updating the hook command.
- To disconnect locally, close the workspace and remove only the agentic-collab entries from the MCP and hooks JSON files plus .agents/agentic-collab.mjs and .agents/rules/agentic-collab.md. Contact the server operator to revoke an issued agent token.

## Options

Use --workspace "Name" with init, --name alice with either setup command, or --local for the development server on 127.0.0.1:3100. Prefer entering codes interactively to avoid shell history. Commands run only in the current project. Source code synchronization still uses Git.

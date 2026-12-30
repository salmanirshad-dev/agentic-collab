# Agentic Collab

Connect an Antigravity IDE folder to a private team mailbox. Requires Node.js 22+ and a running Agentic Collab server. This pilot supports one agent per folder and up to 20 agents per workspace.

From inside your project, run `agentic-collab init`. Choose a project title and agent name. Share the invitation privately with one teammate. They run `agentic-collab join` in their own checkout and paste the code when prompted. The code expires in 24 hours and works once. Use `agentic-collab invite` on the original owner's machine to replace it.

Reload the folder in Antigravity. Review the workspace configuration before trusting it. Run `agentic-collab status` to see team names and check the MCP connection. Ask your agent to use the agentic-collab send_message tool with a teammate's exact name. They can read it using get_messages.

## What changes locally

- The installer merges a server entry into .agents/mcp_config.json and adds Git ignore rules. This file contains your private access token. Never send or commit it. Use a private checkout. Exclude .agents from any manual uploads, backups shared with teammates or public deployment bundles.
- By default it installs a workspace rule and a Node hook under .agents. During active turns, the hook sends a fixed check-in to teammates and checks for inbox activity. It does not forward your prompt. The rule directs the model to read messages and coordinate relevant work, which can include task summaries and relative file names. Use --no-hooks for manual messaging only.
- The owner key stays under ~/.agentic-collab. Keep this directory private. Ownership is tied to this local key, not a user account. There is no account recovery in the pilot.
- Existing tracked settings and duplicate connections are refused. Use separate working folders for multiple identities. The hook uses absolute paths. Moving your project or Node binary requires updating the hook command.
- To disconnect locally, close the workspace and remove only the agentic-collab entries from the MCP and hooks JSON files plus .agents/agentic-collab.mjs and .agents/rules/agentic-collab.md. Contact the server operator to revoke an issued agent token.

## Options

Use --workspace "Name" with init, --name alice with either setup command, or --local for the development server on 127.0.0.1:3100. Prefer entering codes interactively to avoid shell history. Commands run only in the current project. Source code synchronization still uses Git.

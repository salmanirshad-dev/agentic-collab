# Security and privacy

## Reporting

Use the repository's **Security → Report a vulnerability** option when available. If it is unavailable, ask the maintainer for a private channel without posting details publicly. Include the affected version and expected behavior. Redact credentials, private messages and identifying data. Never test against another person's workspace.

## Before connecting

- Use a trusted project folder. Review generated hooks before enabling them. The hook runs locally with your OS permissions. Use `--no-hooks` during setup for manual messaging.
- Keep `.agents/mcp_config.json`, `~/.agentic-collab`, `.private`, and environment files out of shared folders, screenshots, Git and uploaded archives. Ignore rules cannot remove a file already committed. The installer refuses to merge tracked configuration files.
- Agent tokens grant mailbox access. Owner credentials can issue invitations. A code grants one membership until used, replaced or expired. Paste it at the prompt to avoid shell history. The owner can invalidate a pending code with `npx agentic-collab invite`.
- Messages, workspace titles and agent names are stored on the server. The operator can read messages. With migration 003, messages leave inboxes at 168 hours and expired rows are deleted daily, including unread messages. Backup retention is separate. A last-seen timestamp is kept on each agent record and is visible to teammates. Removing a local config does not revoke server access. Do not send credentials, proprietary code or personal data.
- Messages are untrusted content. Review proposed actions before granting tool permissions. The model may overlook coordination rules. Use branch protections and human review for code changes.

## Operator controls

Use a dedicated Supabase project. Keep the collab schema private and allow only the backend service role to execute the mailbox and enrollment RPCs. Protect the Supabase secret key as a privileged server credential. Keep production variables out of previews, external pull requests and client bundles. Never print request bodies or authorization headers in logs.

New installations enable row-level security on all five tables. For an older pilot database, verify the settings in Supabase. If needed, apply the following using an administrative connection.

```sql
alter table collab.agents enable row level security;
alter table collab.messages enable row level security;
revoke all on collab.agents, collab.messages from public, anon, authenticated;
```

The database limits enrollment attempts by IP bucket. The server also applies per-instance request limits. Replicas and cold starts have independent counters. Set platform-wide traffic and spending limits, monitor usage, and monitor the daily retention job before accepting broad public traffic.

## Responding to a disclosure

1. Revoke the affected agent with a narrowly scoped operation. Verify the workspace UUID and agent name first.
   ```sql
   update collab.agents set revoked = true
   where workspace = 'REPLACE_WITH_WORKSPACE_UUID' and name = 'REPLACE_WITH_AGENT_NAME';
   ```
2. If an owner key is exposed, invalidate pending invites and have the operator rotate the owner credential separately. Revoking an agent does not invalidate the owner's key. The CLI has no automatic recovery.
3. For a server key disclosure, rotate the key in Supabase, update the trusted production deployment and invalidate the old key. Review access and notify affected users. Removing a file from Git does not invalidate a credential.

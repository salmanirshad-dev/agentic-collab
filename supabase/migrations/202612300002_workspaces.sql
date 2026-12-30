begin;
-- Existing pilot agents keep their original UUIDs and mailbox permissions.
create table if not exists collab.workspaces (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 80),
  owner_hash text unique not null,
  created_at timestamptz not null default now()
);
create table if not exists collab.invites (
  workspace uuid primary key references collab.workspaces,
  code_hash text unique not null,
  expires_at timestamptz not null
);
create table if not exists collab.signup_limits (
  bucket text primary key, started timestamptz not null, attempts int not null
);
alter table collab.workspaces enable row level security;
alter table collab.invites enable row level security;
alter table collab.signup_limits enable row level security;
revoke all on collab.workspaces, collab.invites, collab.signup_limits from public, anon, authenticated;

create or replace function public.collab_workspace(
  op text, credential text, agent_name text, project_title text,
  invite_hash text, admin_hash text, client_bucket text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  space collab.workspaces%rowtype;
  member_name text;
  team jsonb;
  attempts_used int;
begin
  if op in ('init','join') then
    delete from collab.signup_limits where started < now()-interval '1 hour';
    insert into collab.signup_limits values(client_bucket,now(),1)
      on conflict(bucket) do update set attempts=collab.signup_limits.attempts+1
      returning attempts into attempts_used;
    if attempts_used>30 then return '{"error":"limit"}'; end if;
  end if;
  if op='init' then
    insert into collab.workspaces(title,owner_hash) values(project_title,admin_hash) returning * into space;
  elsif op='join' then
    -- Lock the workspace before consuming the invite, in the same order as rotation.
    select w.* into space from collab.workspaces w join collab.invites i on i.workspace=w.id
      where i.code_hash=invite_hash for update of w;
    if not found then return '{"error":"invalid_invite"}'; end if;
    if exists(select 1 from collab.agents where workspace=space.id and name=agent_name) then
      return '{"error":"name_taken"}';
    end if;
    if (select count(*) from collab.agents where workspace=space.id and not revoked)>=20 then
      return '{"error":"team_full"}';
    end if;
    delete from collab.invites where workspace=space.id and code_hash=invite_hash and expires_at>clock_timestamp();
    if not found then return '{"error":"invalid_invite"}'; end if;
  elsif op='invite' then
    select * into space from collab.workspaces where owner_hash=credential for update;
    if not found then return '{"error":"unauthorized"}'; end if;
  elsif op in ('status','checkin') then
    select w.* into space from collab.workspaces w join collab.agents a on a.workspace=w.id
      where a.token_hash=credential and not a.revoked;
    if not found then return '{"error":"unauthorized"}'; end if;
    select name into member_name from collab.agents where token_hash=credential;
    if op='checkin' then
      perform 1 from collab.agents where workspace=space.id order by name for no key update;
      insert into collab.messages(workspace,sender,recipient,body)
        select space.id,member_name,name,'[Check-in] '||member_name||' is starting a new turn.'
        from collab.agents where workspace=space.id and name<>member_name and not revoked;
    end if;
  else raise exception 'Invalid operation';
  end if;
  if op in ('init','join') then
    insert into collab.agents(workspace,name,token_hash) values(space.id,agent_name,credential);
    member_name:=agent_name;
  end if;
  if op in ('init','invite') then
    insert into collab.invites values(space.id,invite_hash,now()+interval '24 hours')
      on conflict(workspace) do update set code_hash=excluded.code_hash,expires_at=excluded.expires_at;
  end if;
  select jsonb_agg(name order by name) into team from collab.agents where workspace=space.id and not revoked;
  return jsonb_build_object('workspace',space.title,'agent',member_name,'members',team,
    'latest', (select id::text from collab.messages where workspace=space.id and recipient=member_name order by collab.messages.id desc limit 1));
end;
$$;
revoke all on function public.collab_workspace(text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.collab_workspace(text,text,text,text,text,text,text) to service_role;
commit;

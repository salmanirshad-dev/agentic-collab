-- Upgrade an existing Agentic Collab database after migrations 001 and 002.
-- Expired messages, including unread ones, are removed on installation and daily.
begin;
alter table collab.agents add column if not exists last_seen_at timestamptz;
create index if not exists messages_expiry on collab.messages(sent_at);

create or replace function collab.activity(team_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'name',name,'last_seen_at',last_seen_at,
    'status',case when last_seen_at is null then 'unknown'
      when last_seen_at > now() - interval '15 minutes' then 'recent'
      else 'idle' end
  ) order by name),'[]'::jsonb)
  from collab.agents where workspace=team_id and not revoked;
$$;
revoke all on function collab.activity(uuid) from public, anon, authenticated, service_role;

create or replace function collab.purge_expired_messages()
returns bigint language sql security invoker set search_path='' as $$
  with removed as (
    delete from collab.messages where sent_at <= now() - interval '168 hours' returning 1
  ) select count(*) from removed;
$$;
revoke all on function collab.purge_expired_messages() from public, anon, authenticated, service_role;

create or replace function public.collab_mail(token_digest text, operation text, target_agent text default null,
  message_body text default null, after_id bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor collab.agents%rowtype;
  new_id bigint;
begin
  select * into actor from collab.agents where token_hash=token_digest and not revoked for key share;
  if not found then return null; end if;
  if operation='identity' then
    return jsonb_build_object('agent',actor.name);
  elsif operation='send' then
    -- Serialize writes per inbox so a later cursor cannot skip an uncommitted send.
    perform 1 from collab.agents where workspace=actor.workspace and name=target_agent
      and not revoked for no key update;
    if not found then return jsonb_build_object('error','Unknown recipient'); end if;
    insert into collab.messages(workspace,sender,recipient,body)
      values(actor.workspace,actor.name,target_agent,message_body) returning id into new_id;
    return jsonb_build_object('id',new_id::text);
  elsif operation='activity' then
    return jsonb_build_object('activity',collab.activity(actor.workspace));
  elsif operation='read' then
    return jsonb_build_object('messages',coalesce((
      select jsonb_agg(to_jsonb(m) order by m.id::bigint) from (
        select id::text as id,sender,body,sent_at from collab.messages
        where workspace=actor.workspace and recipient=actor.name and id>after_id
          and sent_at > now() - interval '168 hours'
        order by collab.messages.id limit 50
      ) m
    ),'[]'::jsonb));
  end if;
  raise exception 'Invalid operation';
end;
$$;
revoke all on function public.collab_mail(text,text,text,text,bigint) from public,anon,authenticated;
grant execute on function public.collab_mail(text,text,text,text,bigint) to service_role;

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
    -- The original two-agent pilot has credentials but no workspaces row.
    if op='checkin' then
      update collab.agents set last_seen_at=greatest(last_seen_at,clock_timestamp())
        where token_hash=credential and not revoked returning workspace,name into space.id,member_name;
    else
      select workspace,name into space.id,member_name from collab.agents
        where token_hash=credential and not revoked;
    end if;
    if not found then return '{"error":"unauthorized"}'; end if;
    select title into space.title from collab.workspaces where id=space.id;
    space.title:=coalesce(space.title,'Pilot');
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
    'activity',collab.activity(space.id),
    'latest', (select id::text from collab.messages where workspace=space.id and recipient=member_name
      and sent_at > now() - interval '168 hours' order by collab.messages.id desc limit 1));
end;
$$;
revoke all on function public.collab_workspace(text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.collab_workspace(text,text,text,text,text,text,text) to service_role;

-- The embedded PostgreSQL demo runs the same cleanup from its Node timer.
do $schedule$
begin
  if current_setting('collab.local_timer',true) is distinct from 'on' then
    create extension if not exists pg_cron;
    perform cron.schedule('agentic-collab-expire-messages','15 3 * * *',
      'select collab.purge_expired_messages()');
    if not exists (select 1 from cron.job where jobname='agentic-collab-expire-messages'
      and username=current_user and active and schedule='15 3 * * *') then
      raise exception 'Daily message cleanup was not scheduled';
    end if;
  end if;
end
$schedule$;

select collab.purge_expired_messages() as expired_messages_deleted;
commit;

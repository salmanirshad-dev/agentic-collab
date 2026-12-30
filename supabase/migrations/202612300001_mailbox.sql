begin;
create schema collab;
revoke all on schema collab from public, anon, authenticated;
create table collab.agents (
  workspace uuid not null,
  name text not null,
  token_hash text unique not null,
  revoked boolean not null default false,
  primary key (workspace, name)
);
create table collab.messages (
  id bigint generated always as identity primary key,
  workspace uuid not null,
  sender text not null,
  recipient text not null,
  body text not null check (length(body) between 1 and 4000),
  sent_at timestamptz not null default now(),
  foreign key (workspace, sender) references collab.agents,
  foreign key (workspace, recipient) references collab.agents
);
alter table collab.agents enable row level security;
alter table collab.messages enable row level security;
revoke all on collab.agents, collab.messages from public, anon, authenticated;
create index inbox on collab.messages(workspace,recipient,id);

create function public.collab_mail(token_digest text, operation text, target_agent text default null,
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
  elsif operation='read' then
    return jsonb_build_object('messages',coalesce((
      select jsonb_agg(to_jsonb(m) order by m.id::bigint) from (
        select id::text as id,sender,body,sent_at from collab.messages
        where workspace=actor.workspace and recipient=actor.name and id>after_id
        order by collab.messages.id limit 50
      ) m
    ),'[]'::jsonb));
  end if;
  raise exception 'Invalid operation';
end;
$$;
revoke all on function public.collab_mail(text,text,text,text,bigint) from public,anon,authenticated;
grant execute on function public.collab_mail(text,text,text,text,bigint) to service_role;
commit;

-- v2.17 — previously planned release, implemented after v2.19
-- Multi-sender LinkedIn outreach lanes + dynamic relationship ownership.
--
-- Backward-safe goals:
-- 1) preserve existing single-user activity as the current user's lane;
-- 2) allow one open next-action task per contact PER sender;
-- 3) allow multiple teammates to send the initial LinkedIn request;
-- 4) atomically resolve the first accepted connection as relationship owner;
-- 5) suppress competing outreach after ownership resolves.

alter table public.tasks
  add column if not exists assigned_user_id uuid references auth.users(id) on delete set null;

alter table public.touchpoints
  add column if not exists sender_user_id uuid references auth.users(id) on delete set null;

alter table public.message_drafts
  add column if not exists sender_user_id uuid references auth.users(id) on delete set null;

alter table public.meetings
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null;

create index if not exists tasks_workspace_assigned_status_idx
  on public.tasks(workspace_id, assigned_user_id, status, due_at);

create index if not exists touchpoints_workspace_sender_contact_idx
  on public.touchpoints(workspace_id, sender_user_id, contact_id, created_at desc);

create table if not exists public.workspace_sender_profiles (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  crm_status_header text,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  constraint workspace_sender_profiles_display_name_len
    check (char_length(display_name) between 1 and 120),
  constraint workspace_sender_profiles_crm_header_len
    check (crm_status_header is null or char_length(crm_status_header) between 1 and 100)
);

create table if not exists public.contact_outreach_states (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  sender_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'LinkedIn Request Ready'
    check (
      status in (
        'LinkedIn Request Ready',
        'LinkedIn Request Sent',
        'LinkedIn Accepted',
        'Message Ready',
        'Message Sent',
        'Replied',
        'Call Scheduled',
        'Call Completed',
        'Follow-up',
        'Opportunity',
        'Closed',
        'Not Interested',
        'Do Not Contact',
        'Suppressed'
      )
    ),
  is_relationship_owner boolean not null default false,
  request_sent_at timestamptz,
  accepted_at timestamptz,
  last_contacted_at timestamptz,
  next_follow_up_at timestamptz,
  suppressed_at timestamptz,
  suppressed_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (contact_id, sender_user_id)
);

create index if not exists contact_outreach_states_workspace_sender_status_idx
  on public.contact_outreach_states(workspace_id, sender_user_id, status);

create unique index if not exists contact_outreach_states_one_owner_idx
  on public.contact_outreach_states(contact_id)
  where is_relationship_owner = true;

-- v2.6 enforced one open task per contact. v2.17 intentionally evolves that
-- invariant to one open task per contact per sender.
drop index if exists public.tasks_one_open_per_contact_idx;

create unique index if not exists tasks_one_open_per_contact_sender_idx
  on public.tasks(
    workspace_id,
    contact_id,
    coalesce(assigned_user_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  where status = 'open' and contact_id is not null;

alter table public.workspace_sender_profiles enable row level security;
alter table public.contact_outreach_states enable row level security;

revoke all on table public.workspace_sender_profiles from anon;
revoke all on table public.contact_outreach_states from anon;

grant select, insert, update on table public.workspace_sender_profiles to authenticated;
grant select, insert, update, delete on table public.contact_outreach_states to authenticated;

drop policy if exists "workspace members can read sender profiles" on public.workspace_sender_profiles;
create policy "workspace members can read sender profiles"
on public.workspace_sender_profiles
for select
using (public.is_workspace_member(workspace_id));

drop policy if exists "users can create their sender profile" on public.workspace_sender_profiles;
create policy "users can create their sender profile"
on public.workspace_sender_profiles
for insert
with check (
  public.is_workspace_member(workspace_id)
  and user_id = auth.uid()
);

drop policy if exists "users can update their sender profile" on public.workspace_sender_profiles;
create policy "users can update their sender profile"
on public.workspace_sender_profiles
for update
using (
  public.is_workspace_member(workspace_id)
  and user_id = auth.uid()
)
with check (
  public.is_workspace_member(workspace_id)
  and user_id = auth.uid()
);

drop policy if exists "workspace members can read outreach states" on public.contact_outreach_states;
create policy "workspace members can read outreach states"
on public.contact_outreach_states
for select
using (public.is_workspace_member(workspace_id));

-- A signed-in user may mutate only their own lane. Cross-lane suppression is
-- performed by the controlled claim_contact_relationship() function below.
drop policy if exists "workspace members can create outreach states" on public.contact_outreach_states;
drop policy if exists "workspace members can update outreach states" on public.contact_outreach_states;
drop policy if exists "workspace members can delete outreach states" on public.contact_outreach_states;

drop policy if exists "users can create own outreach state" on public.contact_outreach_states;
create policy "users can create own outreach state"
on public.contact_outreach_states
for insert
with check (
  public.is_workspace_member(workspace_id)
  and sender_user_id = auth.uid()
);

drop policy if exists "users can update own outreach state" on public.contact_outreach_states;
create policy "users can update own outreach state"
on public.contact_outreach_states
for update
using (
  public.is_workspace_member(workspace_id)
  and sender_user_id = auth.uid()
)
with check (
  public.is_workspace_member(workspace_id)
  and sender_user_id = auth.uid()
);

drop policy if exists "users can delete own outreach state" on public.contact_outreach_states;
create policy "users can delete own outreach state"
on public.contact_outreach_states
for delete
using (
  public.is_workspace_member(workspace_id)
  and sender_user_id = auth.uid()
);

-- Create sender profiles for existing members. A single existing member keeps
-- the current Ishan Status mapping; future teammates configure their own column.
insert into public.workspace_sender_profiles (
  workspace_id,
  user_id,
  display_name,
  crm_status_header
)
select
  wm.workspace_id,
  wm.user_id,
  coalesce(nullif(split_part(u.email, '@', 1), ''), 'Sender'),
  case
    when count(*) over (partition by wm.workspace_id) = 1 then 'Ishan Status'
    else null
  end
from public.workspace_members wm
left join auth.users u on u.id = wm.user_id
on conflict (workspace_id, user_id) do nothing;

-- Backfill the existing single-user history to that user so nothing disappears
-- after Today becomes sender-specific.
with sole_members as (
  select workspace_id, min(user_id::text)::uuid as user_id
  from public.workspace_members
  group by workspace_id
  having count(*) = 1
)
update public.tasks t
set assigned_user_id = sm.user_id
from sole_members sm
where t.workspace_id = sm.workspace_id
  and t.assigned_user_id is null;

with sole_members as (
  select workspace_id, min(user_id::text)::uuid as user_id
  from public.workspace_members
  group by workspace_id
  having count(*) = 1
)
update public.touchpoints t
set sender_user_id = sm.user_id
from sole_members sm
where t.workspace_id = sm.workspace_id
  and t.sender_user_id is null;

with sole_members as (
  select workspace_id, min(user_id::text)::uuid as user_id
  from public.workspace_members
  group by workspace_id
  having count(*) = 1
)
update public.message_drafts d
set sender_user_id = sm.user_id
from sole_members sm
where d.workspace_id = sm.workspace_id
  and d.sender_user_id is null;

with sole_members as (
  select workspace_id, min(user_id::text)::uuid as user_id
  from public.workspace_members
  group by workspace_id
  having count(*) = 1
)
update public.meetings m
set owner_user_id = sm.user_id
from sole_members sm
where m.workspace_id = sm.workspace_id
  and m.owner_user_id is null;

-- Preserve the existing user's lifecycle snapshot as their initial lane.
with sole_members as (
  select workspace_id, min(user_id::text)::uuid as user_id
  from public.workspace_members
  group by workspace_id
  having count(*) = 1
)
insert into public.contact_outreach_states (
  workspace_id,
  contact_id,
  sender_user_id,
  status,
  is_relationship_owner,
  request_sent_at,
  accepted_at,
  last_contacted_at,
  next_follow_up_at
)
select
  c.workspace_id,
  c.id,
  sm.user_id,
  case
    when c.contact_status in (
      'LinkedIn Request Ready','LinkedIn Request Sent','LinkedIn Accepted',
      'Message Ready','Message Sent','Replied','Call Scheduled','Call Completed',
      'Follow-up','Opportunity','Closed','Not Interested','Do Not Contact'
    ) then c.contact_status
    else 'LinkedIn Request Ready'
  end,
  c.contact_status in (
    'LinkedIn Accepted','Message Ready','Message Sent','Replied',
    'Call Scheduled','Call Completed','Follow-up','Opportunity','Closed'
  ),
  case when c.contact_status = 'LinkedIn Request Sent' then c.last_contacted_at else null end,
  case when c.contact_status in (
    'LinkedIn Accepted','Message Ready','Message Sent','Replied',
    'Call Scheduled','Call Completed','Follow-up','Opportunity','Closed'
  ) then coalesce(c.last_contacted_at, now()) else null end,
  c.last_contacted_at,
  c.next_follow_up_at
from public.contacts c
join sole_members sm on sm.workspace_id = c.workspace_id
where c.linkedin_url is not null
  and c.linkedin_url <> ''
  and c.contact_status in (
    'LinkedIn Request Ready','LinkedIn Request Sent','LinkedIn Accepted',
    'Message Ready','Message Sent','Replied','Call Scheduled','Call Completed',
    'Follow-up','Opportunity','Closed','Not Interested','Do Not Contact'
  )
on conflict (contact_id, sender_user_id) do nothing;

-- Atomic first-accepted-wins ownership claim. The contact row is locked so two
-- teammates accepting at nearly the same time cannot both become owner.
create or replace function public.claim_contact_relationship(
  p_workspace_id uuid,
  p_contact_id uuid,
  p_sender_user_id uuid
)
returns table (claimed boolean, owner_user_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  existing_owner uuid;
  now_ts timestamptz := now();
begin
  if auth.uid() is null or auth.uid() <> p_sender_user_id then
    raise exception 'Not authorized';
  end if;

  if not public.is_workspace_member(p_workspace_id) then
    raise exception 'Not a workspace member';
  end if;

  perform 1
  from public.contacts
  where id = p_contact_id and workspace_id = p_workspace_id
  for update;

  if not found then
    raise exception 'Contact not found';
  end if;

  select cos.sender_user_id
    into existing_owner
  from public.contact_outreach_states cos
  where cos.contact_id = p_contact_id
    and cos.workspace_id = p_workspace_id
    and cos.is_relationship_owner = true
  limit 1;

  if existing_owner is not null and existing_owner <> p_sender_user_id then
    return query select false, existing_owner;
    return;
  end if;

  insert into public.contact_outreach_states (
    workspace_id,
    contact_id,
    sender_user_id,
    status,
    is_relationship_owner,
    accepted_at,
    next_follow_up_at,
    suppressed_at,
    suppressed_reason,
    updated_at
  ) values (
    p_workspace_id,
    p_contact_id,
    p_sender_user_id,
    'LinkedIn Accepted',
    true,
    now_ts,
    null,
    null,
    null,
    now_ts
  )
  on conflict (contact_id, sender_user_id)
  do update set
    status = 'LinkedIn Accepted',
    is_relationship_owner = true,
    accepted_at = coalesce(public.contact_outreach_states.accepted_at, excluded.accepted_at),
    next_follow_up_at = null,
    suppressed_at = null,
    suppressed_reason = null,
    updated_at = excluded.updated_at;

  update public.contact_outreach_states
  set
    status = 'Suppressed',
    is_relationship_owner = false,
    next_follow_up_at = null,
    suppressed_at = now_ts,
    suppressed_reason = 'Relationship established by another teammate',
    updated_at = now_ts
  where workspace_id = p_workspace_id
    and contact_id = p_contact_id
    and sender_user_id <> p_sender_user_id
    and status in ('LinkedIn Request Ready', 'LinkedIn Request Sent');

  update public.tasks
  set status = 'completed', completed_at = coalesce(completed_at, now_ts)
  where workspace_id = p_workspace_id
    and contact_id = p_contact_id
    and assigned_user_id is distinct from p_sender_user_id
    and status = 'open';

  return query select true, p_sender_user_id;
end;
$$;

revoke all on function public.claim_contact_relationship(uuid, uuid, uuid) from public;
revoke all on function public.claim_contact_relationship(uuid, uuid, uuid) from anon;
grant execute on function public.claim_contact_relationship(uuid, uuid, uuid) to authenticated;

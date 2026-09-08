-- Discovery, LinkedIn-first lifecycle, meetings, and editable research

-- Expand the contact lifecycle while preserving existing data.
alter table public.contacts drop constraint if exists contacts_contact_status_check;

update public.contacts
set contact_status = case
  when contact_status = 'Identified' then 'Recommended'
  when contact_status = 'Message Ready' and linkedin_url is null then 'Researching'
  when contact_status = 'Message Ready' and linkedin_url is not null then 'LinkedIn Request Ready'
  when contact_status = 'Request Accepted' then 'LinkedIn Accepted'
  when contact_status = 'Meeting Booked' then 'Call Scheduled'
  else contact_status
end;

alter table public.contacts
  add constraint contacts_contact_status_check
  check (contact_status in (
    'Recommended',
    'Researching',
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
    'Do Not Contact'
  ));

-- Add post-call tasks to the daily queue.
alter table public.tasks drop constraint if exists tasks_task_type_check;
alter table public.tasks
  add constraint tasks_task_type_check
  check (task_type in ('new_outreach','follow_up','reply','research','meeting','post_call','other'));

-- Legacy demo/manual rows that do not yet have a LinkedIn URL should return to research.
update public.tasks t
set task_type = 'research',
    title = 'Research and add LinkedIn for ' || c.full_name
from public.contacts c
where t.contact_id = c.id
  and t.status = 'open'
  and t.task_type = 'new_outreach'
  and c.contact_status = 'Researching'
  and c.linkedin_url is null;

-- Store the workspace ICP so recommendations can be regenerated and refined.
create table if not exists public.icp_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null default 'Primary ICP',
  description text not null,
  target_personas text[] not null default '{}',
  filters jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists icp_profiles_workspace_idx on public.icp_profiles(workspace_id, is_active);

create trigger icp_profiles_set_updated_at
before update on public.icp_profiles
for each row execute function public.set_updated_at();

alter table public.icp_profiles enable row level security;
create policy "members crud icp_profiles" on public.icp_profiles
for all using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));

-- Calls live outside touchpoints because they have their own lifecycle and notes.
create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  scheduled_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled','completed','cancelled','no_show')),
  meeting_url text,
  notes text,
  summary text,
  next_step text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists meetings_workspace_idx on public.meetings(workspace_id, scheduled_at);
create index if not exists meetings_contact_idx on public.meetings(contact_id, scheduled_at desc);

create trigger meetings_set_updated_at
before update on public.meetings
for each row execute function public.set_updated_at();

alter table public.meetings enable row level security;
create policy "members crud meetings" on public.meetings
for all using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));


-- Backfill a meeting record for legacy contacts that were previously marked Meeting Booked.
insert into public.meetings (
  workspace_id, contact_id, account_id, scheduled_at, status, notes
)
select
  c.workspace_id,
  c.id,
  c.account_id,
  coalesce(t.due_at, now()),
  'scheduled',
  'Backfilled from the legacy Meeting Booked status.'
from public.contacts c
left join lateral (
  select due_at
  from public.tasks
  where contact_id = c.id and task_type = 'meeting'
  order by created_at desc
  limit 1
) t on true
where c.contact_status = 'Call Scheduled'
  and not exists (
    select 1 from public.meetings m where m.contact_id = c.id
  );

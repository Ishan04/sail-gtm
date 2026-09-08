-- GTM Outbound OS initial schema
-- Supabase / PostgreSQL

create extension if not exists pgcrypto;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','admin','member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_name text not null,
  website text,
  linkedin_url text,
  industry text,
  employee_count integer,
  funding_stage text,
  funding_total numeric,
  headquarters text,
  description text,
  technologies text[] not null default '{}',
  estimated_gtm_complexity integer check (estimated_gtm_complexity between 0 and 100),
  estimated_technical_sales_motion integer check (estimated_technical_sales_motion between 0 and 100),
  account_fit_score integer check (account_fit_score between 0 and 100),
  account_tier text check (account_tier in ('Tier 1','Tier 2','Tier 3')),
  account_status text not null default 'Researching'
    check (account_status in ('Researching','Target','Active','Engaged','Opportunity','Customer','Disqualified')),
  research_summary text,
  source text,
  external_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index accounts_workspace_idx on public.accounts(workspace_id);
create index accounts_score_idx on public.accounts(workspace_id, account_fit_score desc);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  first_name text,
  last_name text,
  full_name text not null,
  title text,
  linkedin_url text,
  email text,
  location text,
  timezone text,
  persona text,
  seniority text,
  persona_fit_score integer check (persona_fit_score between 0 and 100),
  signal_score integer check (signal_score between 0 and 100),
  relationship_score integer check (relationship_score between 0 and 100),
  overall_score integer check (overall_score between 0 and 100),
  personalization_hook text,
  contact_status text not null default 'Identified'
    check (contact_status in (
      'Identified','Researching','Message Ready','Message Sent',
      'Request Accepted','Replied','Meeting Booked','Not Interested','Do Not Contact'
    )),
  source text,
  external_id text,
  last_contacted_at timestamptz,
  next_follow_up_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index contacts_workspace_idx on public.contacts(workspace_id);
create index contacts_account_idx on public.contacts(account_id);
create index contacts_priority_idx on public.contacts(workspace_id, overall_score desc);
create index contacts_followup_idx on public.contacts(workspace_id, next_follow_up_at);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  persona text,
  thesis text,
  messaging_angle text,
  status text not null default 'draft' check (status in ('draft','active','paused','completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.campaign_contacts (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (campaign_id, contact_id)
);

create table public.research_signals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  signal_type text not null,
  title text not null,
  summary text,
  source_url text,
  source_date date,
  strength integer check (strength between 0 and 100),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (account_id is not null or contact_id is not null)
);

create index research_signals_account_idx on public.research_signals(account_id);
create index research_signals_contact_idx on public.research_signals(contact_id);

create table public.message_drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  channel text not null check (channel in ('LinkedIn Connection','LinkedIn DM','Email','Follow-up')),
  subject text,
  generated_message text not null,
  edited_message text,
  personalization_used text,
  value_prop_used text,
  cta_used text,
  model text,
  prompt_version text,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create index message_drafts_contact_idx on public.message_drafts(contact_id, created_at desc);

create table public.touchpoints (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  message_draft_id uuid references public.message_drafts(id) on delete set null,
  channel text not null check (channel in ('LinkedIn Connection','LinkedIn DM','Email','Referral','Other')),
  message text,
  touch_number integer not null default 1,
  sent_at timestamptz,
  response text,
  response_sentiment text check (response_sentiment in ('positive','neutral','negative')),
  outcome text check (outcome in ('No Response','Accepted','Positive Reply','Neutral Reply','Negative Reply','Meeting','Closed')),
  next_follow_up_at timestamptz,
  created_at timestamptz not null default now()
);

create index touchpoints_contact_idx on public.touchpoints(contact_id, created_at desc);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete cascade,
  task_type text not null check (task_type in ('new_outreach','follow_up','reply','research','meeting','other')),
  title text not null,
  due_at timestamptz,
  priority integer not null default 50 check (priority between 0 and 100),
  status text not null default 'open' check (status in ('open','completed','dismissed')),
  metadata jsonb not null default '{}'::jsonb,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index tasks_today_idx on public.tasks(workspace_id, status, due_at, priority desc);

-- Timestamp helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger accounts_set_updated_at
before update on public.accounts
for each row execute function public.set_updated_at();

create trigger contacts_set_updated_at
before update on public.contacts
for each row execute function public.set_updated_at();

create trigger campaigns_set_updated_at
before update on public.campaigns
for each row execute function public.set_updated_at();

-- Workspace membership helper
create or replace function public.is_workspace_member(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = target_workspace
      and wm.user_id = auth.uid()
  );
$$;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.accounts enable row level security;
alter table public.contacts enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_contacts enable row level security;
alter table public.research_signals enable row level security;
alter table public.message_drafts enable row level security;
alter table public.touchpoints enable row level security;
alter table public.tasks enable row level security;

create policy "members can read workspaces"
on public.workspaces for select
using (public.is_workspace_member(id));

-- Workspace creators must be able to read the row returned by the initial
-- INSERT ... SELECT before workspace_members has been bootstrapped.
create policy "creators can read own workspaces"
on public.workspaces for select
using (created_by = auth.uid());

create policy "users can create workspaces"
on public.workspaces for insert
with check (created_by = auth.uid());

create policy "members can read workspace memberships"
on public.workspace_members for select
using (public.is_workspace_member(workspace_id) or user_id = auth.uid());

-- Bootstrap policy: creator may add themselves as the first workspace member.
create policy "workspace creator can add membership"
on public.workspace_members for insert
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.workspaces w
    where w.id = workspace_id and w.created_by = auth.uid()
  )
);

-- Generic member CRUD policies
create policy "members crud accounts" on public.accounts
for all using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));

create policy "members crud contacts" on public.contacts
for all using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));

create policy "members crud campaigns" on public.campaigns
for all using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));

create policy "members crud research_signals" on public.research_signals
for all using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));

create policy "members crud message_drafts" on public.message_drafts
for all using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));

create policy "members crud touchpoints" on public.touchpoints
for all using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));

create policy "members crud tasks" on public.tasks
for all using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));

-- campaign_contacts has no workspace_id, so secure through campaign membership
create policy "members crud campaign_contacts" on public.campaign_contacts
for all
using (
  exists (
    select 1 from public.campaigns c
    where c.id = campaign_id
      and public.is_workspace_member(c.workspace_id)
  )
)
with check (
  exists (
    select 1 from public.campaigns c
    where c.id = campaign_id
      and public.is_workspace_member(c.workspace_id)
  )
);

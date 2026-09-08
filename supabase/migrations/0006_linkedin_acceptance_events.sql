create table if not exists public.linkedin_acceptance_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  fingerprint text not null,
  sender text,
  subject text,
  message_excerpt text,
  status text not null default 'needs_review'
    check (status in ('needs_review','auto_matched','manually_matched','dismissed')),
  matched_contact_id uuid references public.contacts(id) on delete set null,
  candidate_contact_ids uuid[] not null default '{}',
  match_confidence numeric,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, fingerprint)
);

create index if not exists linkedin_acceptance_events_workspace_status_idx
  on public.linkedin_acceptance_events(workspace_id, status, received_at desc);

alter table public.linkedin_acceptance_events enable row level security;

drop policy if exists "members crud linkedin_acceptance_events" on public.linkedin_acceptance_events;
create policy "members crud linkedin_acceptance_events"
on public.linkedin_acceptance_events
for all
using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));

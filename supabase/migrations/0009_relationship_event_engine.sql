-- v2.21 — Event/state engine + automatic next actions
--
-- This is intentionally source-agnostic. Manual actions, timers, Gmail, calendar,
-- safe LinkedIn-related signals, and future integrations can all emit the same
-- relationship event shape without changing the core relationship/task model.

create table if not exists public.relationship_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  owner_user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  source text not null default 'manual',
  idempotency_key text not null,
  occurred_at timestamptz not null default now(),
  payload jsonb not null default '{}'::jsonb,
  state_before text,
  state_after text,
  next_action_title text,
  next_action_due_at timestamptz,
  processed_at timestamptz,
  processing_error text,
  created_at timestamptz not null default now(),
  constraint relationship_events_event_type_len
    check (char_length(event_type) between 1 and 120),
  constraint relationship_events_source_len
    check (char_length(source) between 1 and 80),
  constraint relationship_events_idempotency_key_len
    check (char_length(idempotency_key) between 1 and 300),
  constraint relationship_events_payload_size
    check (octet_length(payload::text) <= 32768),
  constraint relationship_events_state_before_len
    check (state_before is null or char_length(state_before) <= 120),
  constraint relationship_events_state_after_len
    check (state_after is null or char_length(state_after) <= 120),
  constraint relationship_events_next_action_title_len
    check (next_action_title is null or char_length(next_action_title) <= 500),
  constraint relationship_events_processing_error_len
    check (processing_error is null or char_length(processing_error) <= 1000),
  unique (workspace_id, idempotency_key)
);

create index if not exists relationship_events_contact_time_idx
  on public.relationship_events(workspace_id, contact_id, occurred_at desc);

create index if not exists relationship_events_owner_time_idx
  on public.relationship_events(workspace_id, owner_user_id, occurred_at desc);

create index if not exists relationship_events_unprocessed_idx
  on public.relationship_events(workspace_id, processed_at)
  where processed_at is null;

alter table public.relationship_events enable row level security;

revoke all on table public.relationship_events from anon;
revoke delete on table public.relationship_events from authenticated;
grant select, insert, update on table public.relationship_events to authenticated;

-- Workspace members may inspect relationship history.
drop policy if exists "workspace members can read relationship events"
  on public.relationship_events;
create policy "workspace members can read relationship events"
on public.relationship_events
for select
using (public.is_workspace_member(workspace_id));

-- Browser/session-originated events must belong to the current user. Future
-- server-side integrations can write through a server-only secret/service role.
drop policy if exists "users can insert own relationship events"
  on public.relationship_events;
create policy "users can insert own relationship events"
on public.relationship_events
for insert
with check (
  public.is_workspace_member(workspace_id)
  and actor_user_id = auth.uid()
);

-- Processing/reconciliation may update only events emitted by the current user.
drop policy if exists "users can process own relationship events"
  on public.relationship_events;
create policy "users can process own relationship events"
on public.relationship_events
for update
using (
  public.is_workspace_member(workspace_id)
  and actor_user_id = auth.uid()
)
with check (
  public.is_workspace_member(workspace_id)
  and actor_user_id = auth.uid()
);

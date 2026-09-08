-- Security hardening for private GTM workspace data.

-- 1. Ensure RLS remains enabled on every known private application table.
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'workspaces',
    'workspace_members',
    'accounts',
    'contacts',
    'campaigns',
    'campaign_contacts',
    'research_signals',
    'message_drafts',
    'touchpoints',
    'tasks',
    'meetings',
    'icp_profiles',
    'linkedin_acceptance_events'
  ]
  loop
    if to_regclass('public.' || tbl) is not null then
      execute format('alter table public.%I enable row level security', tbl);
      execute format('revoke all on table public.%I from anon', tbl);
    end if;
  end loop;
end $$;

-- 2. Acceptance-email audit data is intentionally narrow.
-- Authenticated users only need to review/update their workspace's rows via RLS.
do $$
begin
  if to_regclass('public.linkedin_acceptance_events') is not null then
    revoke insert, delete on table public.linkedin_acceptance_events from authenticated;
    grant select, update on table public.linkedin_acceptance_events to authenticated;
  end if;
end $$;

-- 3. Limit oversized stored webhook metadata.
do $$
begin
  if to_regclass('public.linkedin_acceptance_events') is not null then
    alter table public.linkedin_acceptance_events
      drop constraint if exists linkedin_acceptance_sender_length;
    alter table public.linkedin_acceptance_events
      add constraint linkedin_acceptance_sender_length
      check (sender is null or char_length(sender) <= 500);

    alter table public.linkedin_acceptance_events
      drop constraint if exists linkedin_acceptance_subject_length;
    alter table public.linkedin_acceptance_events
      add constraint linkedin_acceptance_subject_length
      check (subject is null or char_length(subject) <= 300);

    alter table public.linkedin_acceptance_events
      drop constraint if exists linkedin_acceptance_excerpt_length;
    alter table public.linkedin_acceptance_events
      add constraint linkedin_acceptance_excerpt_length
      check (message_excerpt is null or char_length(message_excerpt) <= 500);
  end if;
end $$;

-- 4. Retention helper. The app also prunes old events opportunistically on webhook runs.
create or replace function public.prune_linkedin_acceptance_events()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer;
begin
  delete from public.linkedin_acceptance_events
  where received_at < now() - interval '30 days';

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.prune_linkedin_acceptance_events() from public;
revoke all on function public.prune_linkedin_acceptance_events() from anon;
revoke all on function public.prune_linkedin_acceptance_events() from authenticated;

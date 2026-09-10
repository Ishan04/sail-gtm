-- v2.22 — Persona templates + signal-based personalization hooks
--
-- AI classifies/researches context; approved sender-specific templates remain deterministic.
-- Manual persona overrides are sticky and must not be silently replaced by AI.

alter table public.contacts
  add column if not exists messaging_persona text
    check (messaging_persona in ('presales','deployment','business_leadership')),
  add column if not exists messaging_persona_source text
    check (messaging_persona_source in ('ai','manual')),
  add column if not exists messaging_persona_overridden_by uuid references auth.users(id) on delete set null,
  add column if not exists messaging_persona_overridden_at timestamptz,
  add column if not exists personalization_signal_type text,
  add column if not exists personalization_signal_text text,
  add column if not exists personalization_signal_source text,
  add column if not exists personalization_signal_source_date date,
  add column if not exists personalized_hook text,
  add column if not exists personalization_confidence text
    check (personalization_confidence in ('HIGH','MEDIUM','LOW')),
  add column if not exists personalization_updated_at timestamptz;

alter table public.message_drafts
  add column if not exists messaging_persona text
    check (messaging_persona in ('presales','deployment','business_leadership')),
  add column if not exists template_version text,
  add column if not exists signal_type text,
  add column if not exists signal_text text,
  add column if not exists signal_source text,
  add column if not exists signal_source_date date,
  add column if not exists personalized_hook text,
  add column if not exists personalization_confidence text
    check (personalization_confidence in ('HIGH','MEDIUM','LOW')),
  add column if not exists message_manually_edited boolean not null default false;

create table if not exists public.workspace_message_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  sender_user_id uuid not null references auth.users(id) on delete cascade,
  persona text not null check (persona in ('presales','deployment','business_leadership')),
  version integer not null default 1 check (version >= 1),
  body_template text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, sender_user_id, persona),
  constraint workspace_message_templates_body_len check (char_length(body_template) between 20 and 5000)
);

create index if not exists workspace_message_templates_sender_idx
  on public.workspace_message_templates(workspace_id, sender_user_id);

alter table public.workspace_message_templates enable row level security;
revoke all on table public.workspace_message_templates from anon;
grant select, insert, update on table public.workspace_message_templates to authenticated;

drop policy if exists "workspace members can read message templates" on public.workspace_message_templates;
create policy "workspace members can read message templates"
on public.workspace_message_templates
for select
using (public.is_workspace_member(workspace_id));

drop policy if exists "senders can create own message templates" on public.workspace_message_templates;
create policy "senders can create own message templates"
on public.workspace_message_templates
for insert
with check (
  public.is_workspace_member(workspace_id)
  and sender_user_id = auth.uid()
);

drop policy if exists "senders can update own message templates" on public.workspace_message_templates;
create policy "senders can update own message templates"
on public.workspace_message_templates
for update
using (
  public.is_workspace_member(workspace_id)
  and sender_user_id = auth.uid()
)
with check (
  public.is_workspace_member(workspace_id)
  and sender_user_id = auth.uid()
);

drop trigger if exists workspace_message_templates_set_updated_at on public.workspace_message_templates;
create trigger workspace_message_templates_set_updated_at
before update on public.workspace_message_templates
for each row execute function public.set_updated_at();

-- Seed only the explicitly approved Ishan copy. Other senders must configure
-- their own approved templates rather than inheriting a false sender claim.
insert into public.workspace_message_templates (
  workspace_id,
  sender_user_id,
  persona,
  version,
  body_template
)
select
  wsp.workspace_id,
  wsp.user_id,
  template.persona,
  1,
  template.body_template
from public.workspace_sender_profiles wsp
cross join (
  values
    (
      'presales',
      $template$Hi [First] — hope things are going well! [PERSONALIZED HOOK]

I stepped away from HBS this year to cofound SAIL. We’re building for technical pre-sales teams with a pretty simple goal: help them win more technical evaluations and make the expertise of their best SEs available across the whole team.

I’m spending a lot of time learning from leaders in the space and would love to grab 15 minutes to hear your perspective if you’re open to it :)$template$
    ),
    (
      'deployment',
      $template$Hi [First] — hope things are going well! [PERSONALIZED HOOK]

I stepped away from HBS this year to cofound SAIL. We’re building for deployment and FDE teams to help them get the right solutions live faster, accelerate customer value and expansion, and make the expertise of their strongest people available across the whole team.

I’m spending a lot of time learning from leaders in the space and would love to grab 15 minutes to hear your perspective if you’re open to it :)$template$
    ),
    (
      'business_leadership',
      $template$Hi [First] — hope things are going well! [PERSONALIZED HOOK]

I stepped away from HBS this year to cofound SAIL. We’re building around a pretty simple idea: help companies scale technical GTM without growing headcount at the same rate — while closing more deals and getting customers live and generating revenue faster.

I’m spending a lot of time learning from leaders in the space and would love to grab 15 minutes to hear your perspective if you’re open to it :)$template$
    )
) as template(persona, body_template)
where lower(trim(wsp.display_name)) = 'ishan'
   or wsp.crm_status_header = 'Ishan Status'
on conflict (workspace_id, sender_user_id, persona) do nothing;

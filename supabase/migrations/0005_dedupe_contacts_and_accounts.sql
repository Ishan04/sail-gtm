-- Merge duplicate CRM contacts and duplicate accounts, preserving history.
-- Root cause addressed: the same real person could exist as two contact rows,
-- so task-level de-duplication alone was insufficient.

-- -----------------------------
-- CONTACT MERGE: CRM row ID
-- -----------------------------
create temporary table contact_merge_map (
  duplicate_id uuid primary key,
  keep_id uuid not null,
  workspace_id uuid not null
) on commit drop;

insert into contact_merge_map (duplicate_id, keep_id, workspace_id)
with ranked as (
  select
    id,
    workspace_id,
    first_value(id) over (
      partition by workspace_id, external_id
      order by updated_at desc, created_at desc, id desc
    ) as keep_id,
    row_number() over (
      partition by workspace_id, external_id
      order by updated_at desc, created_at desc, id desc
    ) as rn
  from public.contacts
  where external_id like 'google-sheet-crm:row:%'
)
select id, keep_id, workspace_id
from ranked
where rn > 1;

-- Before moving tasks, keep only one open task across each merged person.
with all_group_contacts as (
  select duplicate_id as contact_id, keep_id from contact_merge_map
  union
  select keep_id as contact_id, keep_id from contact_merge_map
), ranked_tasks as (
  select
    t.id,
    row_number() over (
      partition by g.keep_id
      order by t.created_at desc, t.id desc
    ) as rn
  from public.tasks t
  join all_group_contacts g on g.contact_id = t.contact_id
  where t.status = 'open'
)
update public.tasks t
set status = 'completed', completed_at = coalesce(t.completed_at, now())
from ranked_tasks r
where t.id = r.id and r.rn > 1;

insert into public.campaign_contacts (campaign_id, contact_id, added_at)
select cc.campaign_id, m.keep_id, min(cc.added_at)
from public.campaign_contacts cc
join contact_merge_map m on m.duplicate_id = cc.contact_id
group by cc.campaign_id, m.keep_id
on conflict (campaign_id, contact_id) do nothing;

delete from public.campaign_contacts cc
using contact_merge_map m
where cc.contact_id = m.duplicate_id;

update public.research_signals r set contact_id = m.keep_id from contact_merge_map m where r.contact_id = m.duplicate_id;
update public.message_drafts d set contact_id = m.keep_id from contact_merge_map m where d.contact_id = m.duplicate_id;
update public.touchpoints t set contact_id = m.keep_id from contact_merge_map m where t.contact_id = m.duplicate_id;
update public.meetings mt set contact_id = m.keep_id from contact_merge_map m where mt.contact_id = m.duplicate_id;
update public.tasks t set contact_id = m.keep_id from contact_merge_map m where t.contact_id = m.duplicate_id;

delete from public.contacts c
using contact_merge_map m
where c.id = m.duplicate_id;

truncate contact_merge_map;

-- -----------------------------
-- CONTACT MERGE: normalized LinkedIn URL
-- -----------------------------
insert into contact_merge_map (duplicate_id, keep_id, workspace_id)
with normalized as (
  select
    id,
    workspace_id,
    lower(rtrim(split_part(split_part(btrim(linkedin_url), '?', 1), '#', 1), '/')) as linkedin_key,
    external_id,
    updated_at,
    created_at
  from public.contacts
  where linkedin_url is not null and btrim(linkedin_url) <> ''
), ranked as (
  select
    id,
    workspace_id,
    first_value(id) over (
      partition by workspace_id, linkedin_key
      order by (external_id like 'google-sheet-crm:row:%') desc, updated_at desc, created_at desc, id desc
    ) as keep_id,
    row_number() over (
      partition by workspace_id, linkedin_key
      order by (external_id like 'google-sheet-crm:row:%') desc, updated_at desc, created_at desc, id desc
    ) as rn
  from normalized
)
select id, keep_id, workspace_id
from ranked
where rn > 1;

with all_group_contacts as (
  select duplicate_id as contact_id, keep_id from contact_merge_map
  union
  select keep_id as contact_id, keep_id from contact_merge_map
), ranked_tasks as (
  select
    t.id,
    row_number() over (
      partition by g.keep_id
      order by t.created_at desc, t.id desc
    ) as rn
  from public.tasks t
  join all_group_contacts g on g.contact_id = t.contact_id
  where t.status = 'open'
)
update public.tasks t
set status = 'completed', completed_at = coalesce(t.completed_at, now())
from ranked_tasks r
where t.id = r.id and r.rn > 1;

insert into public.campaign_contacts (campaign_id, contact_id, added_at)
select cc.campaign_id, m.keep_id, min(cc.added_at)
from public.campaign_contacts cc
join contact_merge_map m on m.duplicate_id = cc.contact_id
group by cc.campaign_id, m.keep_id
on conflict (campaign_id, contact_id) do nothing;

delete from public.campaign_contacts cc
using contact_merge_map m
where cc.contact_id = m.duplicate_id;

update public.research_signals r set contact_id = m.keep_id from contact_merge_map m where r.contact_id = m.duplicate_id;
update public.message_drafts d set contact_id = m.keep_id from contact_merge_map m where d.contact_id = m.duplicate_id;
update public.touchpoints t set contact_id = m.keep_id from contact_merge_map m where t.contact_id = m.duplicate_id;
update public.meetings mt set contact_id = m.keep_id from contact_merge_map m where mt.contact_id = m.duplicate_id;
update public.tasks t set contact_id = m.keep_id from contact_merge_map m where t.contact_id = m.duplicate_id;

delete from public.contacts c
using contact_merge_map m
where c.id = m.duplicate_id;

-- -----------------------------
-- ACCOUNT MERGE: normalized company name
-- -----------------------------
create temporary table account_merge_map (
  duplicate_id uuid primary key,
  keep_id uuid not null,
  workspace_id uuid not null
) on commit drop;

insert into account_merge_map (duplicate_id, keep_id, workspace_id)
with normalized as (
  select
    id,
    workspace_id,
    lower(regexp_replace(btrim(company_name), '\\s+', ' ', 'g')) as company_key,
    source,
    updated_at,
    created_at
  from public.accounts
), ranked as (
  select
    id,
    workspace_id,
    first_value(id) over (
      partition by workspace_id, company_key
      order by (source = 'google-sheet-crm') desc, updated_at desc, created_at desc, id desc
    ) as keep_id,
    row_number() over (
      partition by workspace_id, company_key
      order by (source = 'google-sheet-crm') desc, updated_at desc, created_at desc, id desc
    ) as rn
  from normalized
)
select id, keep_id, workspace_id
from ranked
where rn > 1;

update public.contacts c set account_id = m.keep_id from account_merge_map m where c.account_id = m.duplicate_id;
update public.research_signals r set account_id = m.keep_id from account_merge_map m where r.account_id = m.duplicate_id;
update public.meetings mt set account_id = m.keep_id from account_merge_map m where mt.account_id = m.duplicate_id;
update public.tasks t set account_id = m.keep_id from account_merge_map m where t.account_id = m.duplicate_id;

delete from public.accounts a
using account_merge_map m
where a.id = m.duplicate_id;

-- -----------------------------
-- PREVENT RECURRENCE
-- -----------------------------
create unique index if not exists contacts_unique_crm_row_idx
on public.contacts(workspace_id, external_id)
where external_id like 'google-sheet-crm:row:%';

create unique index if not exists contacts_unique_linkedin_idx
on public.contacts(
  workspace_id,
  (lower(rtrim(split_part(split_part(btrim(linkedin_url), '?', 1), '#', 1), '/')))
)
where linkedin_url is not null and btrim(linkedin_url) <> '';

create unique index if not exists accounts_unique_normalized_name_idx
on public.accounts(
  workspace_id,
  (lower(regexp_replace(btrim(company_name), '\\s+', ' ', 'g')))
);

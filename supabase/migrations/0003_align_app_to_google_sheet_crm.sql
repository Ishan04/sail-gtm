-- One-time cleanup: make each CRM-imported workspace match Google Sheet CRM exactly.
-- Safety: only touches workspaces that already contain at least one contact imported
-- from the Google Sheet CRM (`external_id = google-sheet-crm:row:*`).

-- Abort rather than wiping anything if the CRM import has not happened yet.
do $$
begin
  if not exists (
    select 1
    from public.contacts
    where external_id like 'google-sheet-crm:row:%'
  ) then
    raise exception 'No Google Sheet CRM-imported contacts found. Run Import from CRM before this cleanup.';
  end if;
end $$;

-- Mark accounts represented by CRM contacts as CRM-backed accounts.
update public.accounts a
set source = 'google-sheet-crm'
where exists (
  select 1
  from public.contacts c
  where c.account_id = a.id
    and c.external_id like 'google-sheet-crm:row:%'
);

-- Remove every contact in a CRM-backed workspace that is NOT represented by a CRM row.
-- Child touchpoints, tasks, meetings, research signals and campaign links cascade away.
delete from public.contacts c
where exists (
  select 1
  from public.contacts crm
  where crm.workspace_id = c.workspace_id
    and crm.external_id like 'google-sheet-crm:row:%'
)
and coalesce(c.external_id, '') not like 'google-sheet-crm:row:%';

-- Remove accounts that no longer have any contacts after reconciliation.
delete from public.accounts a
where exists (
  select 1
  from public.contacts crm
  where crm.workspace_id = a.workspace_id
    and crm.external_id like 'google-sheet-crm:row:%'
)
and not exists (
  select 1
  from public.contacts c
  where c.account_id = a.id
);

-- Remove the two original demo campaigns if they still exist.
delete from public.campaigns c
where c.name in (
  'SE leadership — deployment strain',
  'Founder-led technical sales'
)
and exists (
  select 1
  from public.contacts crm
  where crm.workspace_id = c.workspace_id
    and crm.external_id like 'google-sheet-crm:row:%'
);

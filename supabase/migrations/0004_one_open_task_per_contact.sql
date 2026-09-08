-- Enforce the product invariant: one open next-action task per contact.
-- This does not change contacts or the Google Sheet CRM.

-- Close duplicate open tasks, keeping the newest open task for each contact.
with ranked as (
  select
    id,
    row_number() over (
      partition by workspace_id, contact_id
      order by created_at desc, id desc
    ) as rn
  from public.tasks
  where status = 'open'
    and contact_id is not null
)
update public.tasks t
set
  status = 'completed',
  completed_at = coalesce(t.completed_at, now())
from ranked r
where t.id = r.id
  and r.rn > 1;

-- Prevent the duplicate-card problem from recurring at the database layer.
create unique index if not exists tasks_one_open_per_contact_idx
on public.tasks(workspace_id, contact_id)
where status = 'open' and contact_id is not null;

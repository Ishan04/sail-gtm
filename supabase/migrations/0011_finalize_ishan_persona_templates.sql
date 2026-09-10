-- v2.22.2 — Finalize Ishan's approved persona copy
--
-- Updates only Ishan's sender-specific templates to the explicitly finalized copy.
-- Other senders' templates are untouched.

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
      $template$Hi [First], hope things are going well! [PERSONALIZED HOOK]

I just dropped out from my Harvard MBA to join the founding team at SAIL. We’re building for technical sales teams with a pretty simple goal: improve technical win rates and help every SE operate more like the best SE on the team.

I’m spending a lot of time learning from leaders in the space and would love to grab 15 minutes to hear your perspective if you’re open to it :)$template$
    ),
    (
      'deployment',
      $template$Hi [First] — hope things are going well! [PERSONALIZED HOOK]

I just dropped out from my Harvard MBA to join the founding team at SAIL. We’re building for deployment and FDE teams to help them get the right solutions live faster, accelerate customer value and expansion, and make the expertise of their strongest people available across the whole team.

I’m spending a lot of time learning from leaders in the space and would love to grab 15 minutes to hear your perspective if you’re open to it :)$template$
    ),
    (
      'business_leadership',
      $template$Hi [First] — hope things are going well! [PERSONALIZED HOOK]

I just dropped out of my MBA at Harvard to join SAIL's founding team. We're trying to help technical GTM teams close more deals and get customers to live faster, without just hiring their way there.

I’m spending a lot of time learning from leaders in the space and would love to grab 15 minutes to hear your perspective if you’re open to it :)$template$
    )
) as template(persona, body_template)
where lower(trim(wsp.display_name)) = 'ishan'
   or wsp.crm_status_header = 'Ishan Status'
on conflict (workspace_id, sender_user_id, persona)
do update set
  body_template = excluded.body_template,
  version = case
    when workspace_message_templates.body_template is distinct from excluded.body_template
      then workspace_message_templates.version + 1
    else workspace_message_templates.version
  end;

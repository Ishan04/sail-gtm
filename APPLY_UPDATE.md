# GTM Outbound v2.17 — Team Sender Lanes

This update implements the Ishan + Rishabh outreach model.

## Behavior

For a LinkedIn-ready contact:

- Ishan gets `Send LinkedIn request`.
- Rishabh gets `Send LinkedIn request`.
- Each sender has an independent request state.
- Ishan marking his request sent does not remove Rishabh's request task.
- Rishabh marking his request sent does not remove Ishan's request task.
- Whoever gets accepted becomes the relationship owner.
- The winner gets `Send LinkedIn message`.
- The other sender's active outreach lane is suppressed in the app.
- Shared account/contact research remains shared.

The Google Sheet remains sender-specific:
- Ishan app actions -> `Ishan Status`
- Rishabh app actions -> `Rishabh Status`

## Email acceptance automation

NOT ENABLED YET.

For now, acceptance is marked manually from Today:
`Check LinkedIn` -> `Mark accepted`.

The existing email webhook should remain unconfigured.

When email detection is enabled later, each teammate will get a separate private
forwarding pipeline so an Ishan acceptance can only update Ishan's lane and a
Rishabh acceptance can only update Rishabh's lane.

## 1. Apply files

```bash
ditto ~/Downloads/gtm-outbound-v2.17-team-sender-lanes/files ~/Downloads/gtm-outbound
```

## 2. Run migration

```bash
cd ~/Downloads/gtm-outbound
cat supabase/migrations/0008_multi_sender_outreach.sql | pbcopy
```

Supabase:
SQL Editor -> New query -> paste -> Run.

## 3. Update Apps Script

SAIL CRM -> Extensions -> Apps Script.

Replace `Code.gs` with:

`google-apps-script/Code.gs`

Then in Script Properties make sure these exist:

- `CRM_SYNC_SECRET` = your existing secret
- `CRM_SHEET_NAME` = `GTM list`
- `CRM_STATUS_HEADER` = `Ishan Status`
- `CRM_ALLOWED_STATUS_HEADERS` = `Ishan Status,Rishabh Status`

Then:

Deploy -> Manage deployments -> Edit -> New version -> Deploy

The existing Apps Script URL can remain the same.

## 4. Restart

```bash
cd ~/Downloads/gtm-outbound
npm run dev
```

## 5. Verify your sender configuration

Open:

`http://localhost:3000/settings/outreach`

For Ishan:
- Display name: `Ishan`
- Google Sheet status column: `Ishan Status`

Save it.

## Current local limitation

Rishabh cannot use your localhost from his computer.

The data model and queues are now multi-user-ready, but to actually give him his
own login we still need to deploy the app publicly and add him to the same SAIL
workspace.

When he joins:
- his sender profile should be `Rishabh`
- his CRM status column should be `Rishabh Status`
- the app automatically creates his own request lane for eligible contacts

## First test

After applying:
1. Open Today.
2. Confirm header says `Ishan's daily queue`.
3. Start request queue.
4. Send one request and mark it sent.
5. Check Google Sheet: only `Ishan Status` changes.
6. From Today, a sent request can be manually marked Accepted.
7. On acceptance, that sender gets the message task and competing sender lanes
   will be suppressed once another sender exists.

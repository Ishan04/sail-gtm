# Upgrade your existing GTM Outbound OS to v2

This is for the project you already have running locally with Supabase migration `0001_init.sql` applied.

## 1. Keep your existing `.env.local`

Do not overwrite or delete it. It already contains your Supabase URL/key and OpenAI key.

You do **not** need to add `OPENAI_WEB_MODEL`; the app has a default. You can optionally add:

```env
OPENAI_WEB_MODEL=gpt-5.6-luna
```

## 2. Apply the new database migration

From the updated project folder, copy the migration:

```bash
cat supabase/migrations/0002_discovery_lifecycle.sql | pbcopy
```

Then:

1. Open Supabase.
2. Open **SQL Editor**.
3. Click **New query**.
4. Paste.
5. Click **Run**.

Do **not** rerun `0001_init.sql` on your existing database.

The migration:

- upgrades the contact lifecycle,
- creates saved ICP profiles,
- creates call/meeting records,
- adds post-call tasks,
- preserves/migrates existing contact statuses,
- backfills legacy booked-meeting rows where possible.

## 3. Restart the local app

In Cursor terminal:

```bash
Ctrl+C
npm run dev
```

Then refresh:

```text
http://localhost:3000
```

## 4. Check these screens

- **Discover** should appear in the left navigation.
- **Accounts** should still support CSV import and manual add.
- Account pages should have **Find people with AI**.
- Contact pages should have a large **Next action** card.
- Contact pages should keep the **AI Research Card** and allow your own research to be added.
- **Today** should be organized around research, LinkedIn requests, follow-ups, replies, calls, and post-call actions.

## 5. OpenAI API credits

Discovery and AI web research call the OpenAI API and require API billing/credits. Manual company/contact entry, status tracking, your own research notes, LinkedIn lifecycle updates, call tracking, and manually written messages continue to work without an AI call.

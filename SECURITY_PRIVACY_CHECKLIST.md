# Security & Privacy Checklist

## Data access model

### Browser
The browser receives only:
- the Supabase publishable key
- data allowed by authenticated Row Level Security policies

It must never receive:
- Supabase secret/service-role key
- OpenAI API key
- Google Sheet sync secret
- LinkedIn acceptance webhook secret

### Gmail
The application does **not** use Gmail OAuth and does not receive mailbox access.

Recommended flow:

Gmail filter
→ only LinkedIn connection-acceptance notifications
→ dedicated forwarding address
→ inbound email provider
→ authenticated application webhook

Only the forwarded LinkedIn notification reaches the app.

## Supabase

- RLS enabled on all private application tables.
- `anon` role revoked from all CRM/application tables.
- Use `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the browser.
- Prefer `SUPABASE_SECRET_KEY=sb_secret_...` for backend-only admin tasks.
- Do not place the secret key in source control, logs, screenshots, or `NEXT_PUBLIC_*`.
- Rotate the secret immediately if it is ever exposed.
- Production Auth Site URL and redirect allow-list should contain only trusted production URLs plus explicitly needed local development URLs.

## Google Sheet bridge

- Apps Script remains bound to the one CRM spreadsheet.
- OAuth scope is `spreadsheets.currentonly`, not access to all Sheets.
- The request cannot select another sheet or status column.
- Script property controls the only writable status column.
- `Rishabh Status` is explicitly blocked.
- Formula injection is neutralized before writing user/AI-controlled text.
- The webhook requires a 32+ character secret.
- Keep the deployed Apps Script URL and secret server-side.
- Rotate `CRM_SYNC_SECRET` if either is disclosed.

Recommended Script Properties:
- `CRM_SYNC_SECRET` = long random secret
- `CRM_SHEET_NAME` = `GTM list`
- `CRM_STATUS_HEADER` = `Ishan Status`

## LinkedIn acceptance email webhook

- Requires a 32+ character bearer secret.
- Authentication occurs before request-body parsing.
- Payload capped at 128 KB.
- Attachments ignored.
- Only recognized LinkedIn acceptance notifications are processed.
- Only contacts already in `LinkedIn Request Sent` are eligible for automatic matching.
- Exactly one full-name match is required for auto-update.
- Ambiguous matches require manual review.
- Full email bodies and HTML are never stored.
- Only sender, subject and a short text excerpt are stored.
- Acceptance audit events expire after 30 days.
- Duplicate notification fingerprints are ignored.
- Basic per-workspace rate limiting is applied.

## Hosting / Vercel

When deployed:
- Store server secrets as encrypted/sensitive environment variables.
- Never commit `.env.local`.
- Separate Preview and Production secrets if possible.
- Restrict project/team access to the minimum necessary people.
- Turn on deployment protection for previews if the plan supports it.
- Use HTTPS only.
- Do not point inbound webhooks at preview deployments.

## AI / OpenAI

- API key stays server-side only.
- Do not send email bodies to the model for acceptance detection; matching is deterministic.
- AI research receives only prospect/account context needed for the research task.
- Do not put secrets, passwords, private emails, or unrelated CRM data into model prompts.
- Source-backed research must distinguish facts from hypotheses.

## Browser hardening

The app sets:
- frame denial
- MIME sniffing protection
- restrictive referrer policy
- camera/microphone/geolocation disabled
- CSP protections for framing/base/object/form targets
- no-store caching for authenticated CRM routes
- Next.js `X-Powered-By` disabled

## Operational rules

- Never paste secrets into ChatGPT or screenshots.
- Use a password manager for database/API secrets.
- Rotate secrets when a team member with access leaves.
- Review Supabase users/workspace members periodically.
- Remove stale users instead of sharing accounts.
- Back up the Google Sheet / database before destructive migrations.
- Keep manual "Mark accepted" as a fallback; never scrape LinkedIn credentials or browser sessions.

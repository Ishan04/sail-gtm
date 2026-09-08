# GTM Outbound OS

AI-native founder-led outbound workspace for deciding **who to target, why now, what to say, what to do next, and what is converting**.

## Core workflow

```text
ICP / CSV / manual research
        ↓
Recommended or added account
        ↓
Verified contact + LinkedIn
        ↓
LinkedIn Request Ready
        ↓
LinkedIn Request Sent
        ↓
LinkedIn Accepted
        ↓
Message Ready / Message Sent
        ↓
Replied
        ↓
Call Scheduled
        ↓
Call Completed
        ↓
Follow-up / Opportunity / Closed
```

## Three ways to build the target universe

1. **Discover** — define the ICP and use public web research to recommend companies and verified LinkedIn contacts.
2. **CSV import** — upload your own company list, then use **Find people with AI** on an account page.
3. **Manual add** — add companies and people you find yourself through LinkedIn, referrals, events, your network, or independent research.

All three paths flow into the same outbound lifecycle.

## What is implemented

- Supabase email/password authentication and workspace bootstrap
- **Discover**: saved ICP + public-web account and person recommendations
- Recommended people require a direct `linkedin.com/in/...` URL before they can be saved
- **Accounts**: manual add, CSV import, account detail, editable research signals, AI contact discovery
- **People**: manual add, search, filters, scores, lifecycle status, campaign assignment
- **AI Research Card**: saved evidence + optional public web research, source-backed signals, pain hypotheses, positioning
- User-added company/contact research with optional source URLs
- **LinkedIn-first lifecycle** with explicit next actions
- Manual connection request tracking and acceptance tracking
- AI or manually written LinkedIn/email messages
- Reply logging and sentiment
- Call scheduling, call completion, notes, and post-call next steps
- **Today** queue for research, LinkedIn requests, follow-ups, replies, calls, and post-call actions
- **Insights**: contacted, accepted, replies, positive replies, calls scheduled/completed, and conversion breakdowns
- Human-in-the-loop sending: the app never autonomously sends LinkedIn or email messages

## Stack

- Next.js App Router + TypeScript
- Tailwind + shadcn/ui
- Supabase Postgres + Auth + Row Level Security
- OpenAI Responses API + Structured Outputs
- OpenAI hosted web search for discovery and public research

## Existing installation: upgrade to v2

If you already ran `0001_init.sql`, **do not run it again**. Run only:

```text
supabase/migrations/0002_discovery_lifecycle.sql
```

Then restart the Next.js dev server.

See `UPDATE_V2.md` for the exact steps.

## Fresh installation

Run the migrations in order:

```text
supabase/migrations/0001_init.sql
supabase/migrations/0002_discovery_lifecycle.sql
```

### Supabase Auth for local development

In **Authentication → URL Configuration**, use:

```text
http://localhost:3000
```

For email confirmation, configure the confirm-signup template to route through:

```text
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email
```

## Environment variables

```env
NEXT_PUBLIC_SUPABASE_URL=your-project-url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
OPENAI_API_KEY=your-openai-api-key

# Optional model overrides
OPENAI_MODEL=gpt-4o-mini
OPENAI_WEB_MODEL=gpt-5.6-luna
```

`OPENAI_API_KEY` is server-only. Never expose it using a `NEXT_PUBLIC_` variable.

## Run locally

```bash
npm install
npm run dev
```

Open:

```text
http://localhost:3000
```

## Recommended first workflow

1. Open **Discover** and refine the ICP.
2. Generate recommendations and add a verified LinkedIn contact, **or** import a company CSV in Accounts.
3. For a CSV/manual account, open the account and click **Find people with AI**.
4. Open a contact and review the **AI Research Card**.
5. Add any research you discovered yourself.
6. Open LinkedIn and send the connection request.
7. Mark the request sent.
8. When accepted, mark it accepted.
9. Generate or manually write the LinkedIn message and mark it sent.
10. Log the reply.
11. Schedule and complete the call.
12. Record the next step and move the contact to Follow-up, Opportunity, Closed, or Not Interested.
13. Use **Insights** to learn which personas/accounts/messages convert.

## CSV headers

The existing CSV importer supports:

```text
company_name,website,linkedin_url,industry,employee_count,funding_stage,account_tier,account_status
```

`sample-import.csv` is included.

## Product principle

AI recommends and researches; the human decides and sends.

```text
AI recommendation → human review → manual LinkedIn/email action → status update → learning loop
```

For LinkedIn contact discovery, the product is instructed to omit a person when it cannot verify a direct profile URL rather than guess one.

## Development checks

```bash
npm run lint
npm run typecheck
npm run build
```

## Key files

```text
app/(app)/discover/page.tsx
app/(app)/today/page.tsx
app/(app)/accounts/page.tsx
app/(app)/accounts/[id]/page.tsx
app/(app)/people/page.tsx
app/(app)/people/[id]/page.tsx
app/(app)/insights/page.tsx
app/api/ai/discover/route.ts
app/api/ai/account-people/route.ts
app/api/ai/research/route.ts
app/api/ai/message/route.ts
supabase/migrations/0002_discovery_lifecycle.sql
lib/actions/lifecycle.ts
```

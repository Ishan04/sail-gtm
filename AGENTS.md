# SAIL GTM Outbound OS

This repository is a customized GTM operating system for Ishan and Rishabh.

## Core product principle

**AI does the thinking; humans do the relationship.**

Core loop:

**Discover → Prioritize → Assign → Act → Detect → Next Action → Learn**

Do not turn this product into a generic Clay/Apollo/AI-SDR competitor.

## Product rules

- Keep the ICP configurable in the app. Never hardcode SAIL's current ICP.
- Preserve working architecture unless a requested release explicitly changes it.
- Keep releases small, coherent, and versioned.
- Before coding, explain:
  - scope
  - affected files/components
  - database/schema changes
  - security/privacy implications
  - test plan
  - rollback plan
- Avoid unrelated refactors.
- Use proper backward-safe Supabase migrations where practical.
- Do not expose or commit secrets.
- Do not add Gmail, calendar, LinkedIn scraping/automation, or new permissions unless explicitly requested.
- Do not proceed to another version until the current one is confirmed working.
- Run typecheck/lint/tests before calling a release complete.

## Stack

- Next.js App Router / TypeScript
- Supabase Auth + Postgres
- OpenAI API
- Vercel
- Google Sheet CRM sync

## Multi-user outbound

Ishan and Rishabh have separate sender lanes.

- Discover may initially create LinkedIn request work for both senders.
- Each sender has independent outreach state.
- The first accepted LinkedIn connection becomes the relationship owner.
- Once ownership resolves, the other sender's duplicate/pending relationship outreach should be suppressed.
- Future relationship actions default to the owner unless deliberately changed.
- Google Sheet CRM status must remain sender-specific:
  - Ishan → `Ishan Status`
  - Rishabh → `Rishabh Status`
- Never merge or overwrite one sender's CRM lane with the other's.

## Relationship/event architecture

The intended model is:

**event happens → relationship state changes → ownership may change → next action is generated**

Current/manual event concepts include:
- LinkedIn request sent
- LinkedIn request accepted
- message sent
- reply recorded
- meeting scheduled
- meeting completed
- acceptance wait elapsed
- message follow-up wait elapsed

Avoid reverting this into manual CRM maintenance.

## Discover

Discover is intentionally staged for performance and precision.

- ICP remains editable.
- Company discovery/ranking and people discovery/ranking are separate stages.
- Fit is shown as explainable categories such as Strong / Good / Borderline rather than fake precision.
- Borderline candidates may be visible for manual selection.
- Existing manually overridden persona/state data must not be silently replaced.

## Messaging

Messaging personas:

- `presales`
- `deployment`
- `business_leadership`

Approved cold-message bodies are deterministic and sender-specific.

AI may:
- classify the prospect persona
- identify ONE strongest recent company-specific signal
- generate ONE short personalized opening hook

AI must NOT freely generate the full initial cold message.

If there is no sufficiently strong/source-backed signal, omit the personalized hook rather than fabricate one.

Manual persona overrides are sticky.
Manually edited final messages must never be silently overwritten.
`Regenerate Hook` should change only the personalization hook, not the approved body.
Sender-specific claims in Ishan's templates must never be inherited by Rishabh.

## LinkedIn workflow

No scraping or prohibited automation.

The intended human workflow is:

**review message → Copy → Open LinkedIn → send manually → return → Mark sent**

Preserve the direct LinkedIn profile action on outbound message cards whenever a stored LinkedIn URL exists.

## Google Sheet CRM

The Google Sheet remains part of the working CRM workflow.

Preserve:
- sender-specific status columns
- safe status allowlisting
- existing matching/deduplication behavior
- no formula injection
- no unrelated sheet mutations

## Auth / security

- Use separate user accounts; never shared logins.
- Maintain workspace-level RLS.
- Do not expose service-role/admin secrets to the browser.
- `.env.local` must remain uncommitted.
- Do not grant one user access to another user's unrelated private data.
- Production should remain invite-oriented rather than open signup unless deliberately changed.

## Development workflow

Preferred workflow now that multiple people may contribute:

1. Pull latest `main`.
2. Create a feature/fix branch.
3. Make the smallest coherent change.
4. Run typecheck/lint/tests.
5. Review diff.
6. Open a PR.
7. Merge only after approval.
8. Let Vercel deploy from `main`.

Do not push directly to `main` unless explicitly requested.

## Current release

Current production line: **v2.22.2**

Read `docs/PRODUCT_HISTORY.md` before making architectural or versioning decisions.

# SAIL GTM Outbound OS — Product History

This file captures the important version chronology and product decisions so future contributors do not accidentally reinterpret intentional architecture.

## Important versioning note

The version sequence is intentionally non-linear around v2.17:

- v2.18 and v2.19 were implemented first.
- A previously designed v2.17 was then implemented after v2.19.
- Later releases resumed from v2.20 onward.

Do not renumber historical releases.

## Major releases

### v2.10 — Configurable ICP + People UI fix
- ICP became configurable rather than hardcoded.
- Existing records should not silently rescore just because the ICP changes.

### v2.11 / v2.12 — CRM enrichment
- Added and then accelerated CRM enrichment.
- Preserved Google Sheet CRM workflow.

### v2.13 — LinkedIn request mode
- Added explicit LinkedIn request workflow.

### v2.14 / v2.15 / v2.16 — LinkedIn acceptance + security hardening
- Introduced acceptance-detection architecture and hardened security.
- Email/webhook acceptance infrastructure was designed but intentionally left unconfigured.
- No unsafe LinkedIn scraping/automation.

### v2.18 — Faster Discover
- Improved Discover speed.

### v2.19 — Precision Discover
- Introduced staged/two-stage discovery for better precision and reliability.

### v2.17 — Multi-user sender lanes, implemented after v2.19
Core model:

- Ishan and Rishabh may both initially get a LinkedIn request task.
- Each has an independent sender lane.
- First accepted connection becomes relationship owner.
- Other sender's duplicate/pending relationship outreach is suppressed.
- Future relationship actions default to the relationship owner.
- Google Sheet updates are sender-specific.

Database migration:
- `0008_multi_sender_outreach.sql`

### v2.17.1 — Today queue clarification
Today was separated into clearer sections:

- LinkedIn requests
- New messages to send
- Follow-ups
- Awaiting acceptance

Awaiting acceptance is visible state, not a due action.

### v2.20 — Explainable Discover
- Retained v2.19 two-stage company discovery.
- Added two-stage people discovery.
- Replaced unexplained numeric AI fit with Strong / Good / Borderline.
- Added explicit criterion/factor evidence.
- Preserved internal numeric scoring only for ranking/prioritization.

### v2.21 — Event/state engine
Introduced the relationship event model:

**event → state → owner → next action**

Migration:
- `0009_relationship_event_engine.sql`

### v2.21.1 — Nonblocking timer fix
- Prevented Today from hanging while timer events were processed.
- Timer processing became small/asynchronous and bounded.

### v2.21.2 — Borderline Discover visibility
- Fixed behavior where Borderline candidates could disappear entirely after ranking.
- Strong/Good remain recommended/default selected.
- Borderline remains visible but unchecked/manual.
- Did not lower fit thresholds.

### v2.22 — Persona Templates + Signal Hooks
Messaging philosophy changed to:

**AI does not freely generate the full cold message.**

AI now:
- classifies messaging persona
- finds one strongest relevant company signal
- generates one short hook

Approved persona-specific bodies remain deterministic.

Personas:
- `presales`
- `deployment`
- `business_leadership`

Also added:
- sticky manual persona override
- source/confidence/signal metadata
- sender-specific approved templates
- deterministic message assembly
- `Regenerate Hook`
- preservation of manual message edits
- tracking foundation for future persona/template/signal performance analysis

Migration:
- `0010_persona_template_messaging.sql`

### v2.22.1 — Restore Open LinkedIn action
Fixed a UX regression from v2.22.

Outbound message flow must preserve:

**Copy → Open LinkedIn → send manually → Mark sent**

No LinkedIn automation was introduced.

### v2.22.2 — Final templates + Messaging tab
- Finalized Ishan's approved persona copy.
- Removed `Restore Ishan approved copy`.
- Renamed top-level `Campaigns` UI label to `Messaging`.
- Kept the underlying `/campaigns` route for compatibility.
- Approved persona templates appear above campaign experiments.
- Senior pre-sales leadership is classified into the leadership persona unless manually overridden.
- `Open LinkedIn` from v2.22.1 must remain intact.

Migration:
- `0011_finalize_ishan_persona_templates.sql`

## Pending release — v2.22.3 Discover timeout handling (not deployed)

- Keeps the existing two-stage company discovery, model settings, prompts, and ranking.
- Applies one 120-second server deadline, with cancellation shared by data reads and both AI calls.
- Disables automatic SDK retries for this interactive endpoint; the 135-second browser fallback remains.
- Requests a 150-second function duration so the application can return a stage-specific timeout first; verify the deployed platform setting.
- Logs stage/duration/outcome only, without ICP, prospect data, or credentials.
- Cleans up the browser timer on all company-discovery outcomes.
- No schema or CRM/sender-lane changes. This bounds failures; it does not guarantee faster AI completion.

Validation: `npm run typecheck`, targeted ESLint, and
`node --experimental-strip-types --test tests/discovery-deadline.test.mjs tests/discover-route.test.mjs` (Node 22.22+).
Full-repository lint has pre-existing failures in generated `.next` files and unrelated explicit-any code.
Production timing and a real discovery request remain deployment verification steps.
Rollback: revert the release commit; no migration or data rollback required.

## Current product direction

The desired operating loop remains:

**Discover → Prioritize → Assign → Act → Detect → Next Action → Learn**

Likely future product areas include:
- stronger Why Now signals
- more intelligent action-first Today prioritization
- GTM learning loop / outcome analytics
- later, carefully designed Gmail/calendar integrations

Do not implement these automatically just because they are listed here. Each should be a separate, approved, small release.

## Deferred integrations

Gmail is intentionally deferred.

If implemented later, it should feed the existing relationship event/state engine rather than create a parallel sequencing product.

Privacy requirements include:
- least privilege
- secure token storage
- no credentials client-side
- avoid ingesting/storing entire mailbox
- strong per-user authorization
- unrelated private emails must never become visible to teammates

# Google Sheet CRM sync

The app can mirror each contact's lifecycle into your existing Google Sheet CRM.
It only updates the configured owner status column (default: `Ishan Status`) and `Notes`. It never touches `Rishabh Status`.

## What syncs

App status -> Google Sheet value:

- Recommended -> Recommended
- Researching -> Researching
- LinkedIn Request Ready -> Ready to Connect
- LinkedIn Request Sent -> Connection Request Sent
- LinkedIn Accepted / Message Ready -> Request Accepted
- Message Sent -> Message Sent
- Replied -> Replied
- Call Scheduled -> Scheduled
- Call Completed -> Call Completed
- Follow-up -> Follow-up
- Opportunity -> Opportunity
- Closed -> Closed
- Not Interested -> Not Interested

The row is matched by LinkedIn URL first, then by Company + Name. If no row exists, a new one is created.

## Setup (one time)

1. Open the Google Sheet CRM.
2. Go to **Extensions -> Apps Script**.
3. Replace the editor contents with `google-apps-script/Code.gs` from this project.
4. In Apps Script, open **Project Settings -> Script Properties**.
5. Add a property named `CRM_SYNC_SECRET` with a long random value. Save it somewhere temporarily.
6. Click **Deploy -> New deployment -> Web app**.
7. Set **Execute as: Me** and grant access to the web app. For a local app without Google OAuth, the deployment must be reachable without an interactive Google login; the shared secret protects writes.
8. Copy the Web App URL ending in `/exec`.
9. Add these values to `.env.local`:

```env
GOOGLE_SHEET_CRM_WEBHOOK_URL=https://script.google.com/macros/s/.../exec
GOOGLE_SHEET_CRM_SYNC_SECRET=the_same_secret_from_script_properties
GOOGLE_SHEET_CRM_URL=https://docs.google.com/spreadsheets/d/YOUR_SHEET_ID/edit
GOOGLE_SHEET_CRM_TAB=GTM list
GOOGLE_SHEET_CRM_STATUS_HEADER=Ishan Status
```

10. Restart `npm run dev`.

## Behavior

- Adding a person (manual or AI recommendation) creates/updates their CRM row.
- Lifecycle changes automatically update the Google Sheet status.
- Message sent, reply, call scheduled, and call completed all sync.
- Call notes / next steps are appended to Notes rather than replacing existing notes.
- CRM sync failures do not undo the update inside the app; use the **Sync now** button on the contact page to retry.

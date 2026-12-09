# Outreach CRM (inside mtd-api)

Prospect outreach tables, entities, and admin APIs. Deploy with the main API only.

## Auth

Reuses platform admin login. No separate outreach auth.
Protect with JwtAuthGuard + AuthAudience admin (same as /admin).

## API prefix

/api/v1/outreach/...

Key routes: firms, contacts, touchpoints, templates, sequences, tasks/today, suppressions, campaigns, contacts/:id/release|advance-step|stop-sequence.

Cal.com webhook (no JWT): `POST /api/v1/outreach/webhooks/calcom`  
Set `CALCOM_WEBHOOK_SECRET` to match the signing secret in Cal.com.  
On booking created/cancelled/rescheduled: writes demo touchpoints, may create prospect, opens/skips `prepare_demo` tasks.  
Additional guests are included on the booker timeline summary (`guest_emails` on the touchpoint); existing guest prospects get a mirrored note (no auto-create).  
Ops steps: `playbook/calcom-webhook-setup.md`.

## Admin UI

/admin/outreach/queue
/admin/outreach/prospects
/admin/outreach/templates
/admin/outreach/campaigns
/admin/outreach/suppressions

## Database

Same MySQL DB as product. Tables start with outreach_.

Apply:

npm run migration:run

Migrations:
- 1782300000000-AddOutreachCrmTables.ts
- 1782400000000-AddOutreachReleaseHeld.ts

Optional / deploy seed (sequences + full handbook template bodies E/R/S/D/LI, version 1.2):

npm run seed:outreach

Or manually:

mysql -u USER -p DB_NAME < src/database/sql/outreach_002_seed_sequences_templates.sql

Re-run is safe: `ON DUPLICATE KEY UPDATE` refreshes subject/body. Deploy workflow runs `seed:outreach` after migrations. Booking link is locked to https://cal.com/mtd-mytaxdiary/15min. `[Trial link]` still waits on Farhan.

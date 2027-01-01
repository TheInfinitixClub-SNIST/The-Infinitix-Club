# When something goes wrong

Start at the console: `/claude` → **System health**. It shows which part is failing, waiting emails, stuck students and recent errors.

## What to do

| What you see | What it means | What to do |
|---|---|---|
| Site says "Site not available" | Netlify paused the site (plan limit) | Netlify → Billing/Usage. Upgrade, or wait for the next cycle. Students already registered are safe. |
| "We are having a short problem on our side" | Database or Redis is not answering | Look at neonstatus.com and status.render.com. It recovers by itself. Neon "compute time quota" means the plan's hours are used up: upgrade Neon. |
| Nobody can sign in, pages open | Redis restarted or is down | Render → `hack-infi-26-kv`. After a restart everyone signs in once more. Nothing saved is lost. |
| Emails "waiting" | Mail service is down, or today's limit is reached | Nothing. They go out by themselves. Passes can be opened on the dashboard meanwhile. |
| Emails "failed" | The address does not exist, or a day of retries failed | Call the team, correct the email under Participants, press **Send now**. |
| A student can't register | | **Manual entry**. Works even when registration is closed. |
| Payment proof won't upload | | Open the team → **Add their payment**. |
| A new version is broken | | Render → Events → **Rollback**. Netlify → Deploys → an older one → **Publish deploy**. Migration 011 only adds things, so the older version runs on the newer database. |
| You need to stop changes for a while | | Settings → **Maintenance message**. Passes stay readable, and the gate keeps working. |

## Event day without internet

The evening before: Reports & exports → download **Entry Passes** and **Attendance**, and print them. At the gate, tick names on paper and check them in later
with "Find by name". A pass is checked in only when the screen says **CHECKED IN**. "NOT SAVED YET" means try again.

## Settings on Render (Environment)

| Name | What for | Needed |
|---|---|---|
| `BACKUP_DATABASE_URL` | A second, separate database for the nightly copy (2:30 AM IST, last 14 kept) | Strongly advised |
| `ALERT_WEBHOOK_URL` | Alerts to your phone: a Discord or Slack webhook, or `https://ntfy.sh/<long secret name>` | Strongly advised |
| `BREVO_WEBHOOK_SECRET` | 20+ random characters. In Brevo, set the webhook to `<site>/api/report/mail/<secret>` for delivered and bounced emails | Optional |
| `MAIL_DAILY_LIMIT` | Default 290 for Brevo. Raise it if the plan is upgraded; `0` = no limit | Only after an upgrade |

Uptime monitor: check `https://theinfinitixclub.netlify.app/api/health/full` every 5 minutes. It answers 503 when the database or Redis is down.
It wakes the database, so on Neon's free plan use `/api/health` instead (that one only says the server itself is up).

## Backups

- **Nightly**: into `BACKUP_DATABASE_URL`, receipts included. System health shows the last one.
- **By hand**: System health → **Download a copy**. Contains everything except the receipt pictures. It holds personal details: keep it private and delete it by 20 April 2027.
- **Neon** also keeps a short history of its own (Neon → Backup & Restore), which is the quickest way back after a mistake made minutes ago.

## Restoring

Tested by `server/test/reliability.test.mjs`. A restore only goes into an **empty** database, so it can never overwrite the live one.

1. Settings → Maintenance message, so nothing changes meanwhile (if the site still works).
2. Neon → create a new, empty database. Copy its connection string.
3. On a computer with this repository, after `npm ci`:
   ```bash
   DATABASE_URL='<new empty database>' BACKUP_DATABASE_URL='<backup database>' npx tsx server/restore.ts
   ```
   From a downloaded file instead: `DATABASE_URL='<new empty database>' npx tsx server/restore.ts hack-infi-backup.json.gz`
4. Compare the printed numbers with what you expect.
5. Render → Environment → change `DATABASE_URL` to the new database → save. The server restarts on it.
6. Open `/claude`. Emails that were still waiting are marked "failed: restored from a backup", so nobody is emailed twice. Send the ones still needed.

Anything entered after the last backup is missing. Payments can be matched again from the bank statement, and teams added with Manual entry.

## After the event

Until 20 April 2027: download the reports you need, then System health → **Delete student data**. It refuses before the event is over, asks you to type a sentence, and also
empties the backup database. Delete downloaded files, spreadsheets and WhatsApp screenshots by hand. Neon's own history expires after its retention time.

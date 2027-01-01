-- Reliability release. Additive: nothing existing is removed, no team gets a payment deadline, and the previous version of
-- the server keeps working on this schema, so a rollback needs no database change.

-- ---------- Registrations: payment deadline (only set on NEW submissions and promotions), who cancelled, manual entries ----------
alter table hk_registrations add column if not exists pay_by timestamptz;
alter table hk_registrations add column if not exists cancelled_by text;      -- 'student', 'organiser' or 'expired'
alter table hk_registrations add column if not exists source text not null default 'online';
alter table hk_registrations add column if not exists promoted_at timestamptz;
update hk_registrations set cancelled_by = case when cancel_reason = 'Cancelled by student' then 'student' else 'organiser' end
 where status = 'cancelled' and cancelled_by is null;
create index if not exists hk_reg_pay_by on hk_registrations (pay_by) where pay_by is not null and status = 'submitted' and payment_status = 'not_paid';
create index if not exists hk_reg_waiting on hk_registrations (is_demo, submitted_at) where status = 'waitlisted';

-- A cancelled unpaid team that registers again keeps its row and ID; what it looked like before is kept here.
create table if not exists hk_reg_history (
  id              bigserial primary key,
  registration_id uuid not null references hk_registrations (id) on delete cascade,
  ref             text not null,
  snapshot        jsonb not null,
  archived_by     text not null,
  archived_at     timestamptz not null default now()
);
create index if not exists hk_reg_history_reg on hk_reg_history (registration_id);

-- ---------- Email: the log becomes a queue that survives restarts ----------
alter table hk_email_log drop constraint if exists hk_email_log_status_check;
alter table hk_email_log add constraint hk_email_log_status_check
  check (status in ('pending', 'processing', 'sent', 'delivered', 'failed', 'mock'));
alter table hk_email_log add column if not exists body_text text;
alter table hk_email_log add column if not exists builder text;               -- rendered when it is sent (entry passes)
alter table hk_email_log add column if not exists dedupe_key text;
alter table hk_email_log add column if not exists priority int not null default 5;
alter table hk_email_log add column if not exists attempts int not null default 0;
alter table hk_email_log add column if not exists next_attempt_at timestamptz;
alter table hk_email_log add column if not exists locked_at timestamptz;
alter table hk_email_log add column if not exists sent_at timestamptz;
alter table hk_email_log add column if not exists delivered_at timestamptz;
create unique index if not exists hk_email_dedupe on hk_email_log (dedupe_key) where dedupe_key is not null;
create index if not exists hk_email_due on hk_email_log (next_attempt_at) where status in ('pending', 'processing');
create index if not exists hk_email_provider on hk_email_log (provider_id) where provider_id is not null;
update hk_email_log set sent_at = created_at where status = 'sent' and sent_at is null;

-- ---------- Errors and important events, in one place ----------
create table if not exists hk_events (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  level   text not null check (level in ('info', 'warn', 'error')),
  source  text not null,
  message text not null,
  email   text,
  detail  jsonb
);
create index if not exists hk_events_at on hk_events (at desc);

-- ---------- Speed for many teams at once ----------
create index if not exists hk_members_phone on hk_members (phone);
create index if not exists hk_files_owner on hk_files (owner_id, kind);
create index if not exists hk_files_sha on hk_files (sha256);
create index if not exists hk_payments_file on hk_payments (file_id);
create index if not exists hk_passes_reg on hk_passes (registration_id);
create index if not exists hk_audit_reg on hk_audit (registration_id) where registration_id is not null;

-- One bank transaction can pay for one registration only. Skipped (with a notice) if old data already breaks the rule.
do $$ begin
  create unique index if not exists hk_payments_one_utr on hk_payments (upper(utr)) where status = 'approved' and stage = 'hackathon';
exception when unique_violation then
  raise notice 'hk_payments_one_utr not created: the same transaction ID is already approved twice';
end $$;

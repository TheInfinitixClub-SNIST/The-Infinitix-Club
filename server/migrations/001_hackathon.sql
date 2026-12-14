-- HACK-INFI hackathon platform schema. Additive only: touches nothing outside the hk_* tables.
create extension if not exists pgcrypto;

-- Google-authenticated people (students and admins alike).
create table hk_users (
  id            uuid primary key default gen_random_uuid(),
  google_sub    text unique not null,
  email         text unique not null check (email = lower(email)),
  name          text,
  picture       text,
  created_at    timestamptz not null default now(),
  last_login_at timestamptz
);

-- Admin roles, keyed by Google email. Checked on every request, so removing a row revokes access at once.
create table hk_admins (
  email      text primary key check (email = lower(email)),
  role       text not null check (role in ('super', 'payment', 'coordinator', 'gate')),
  active     boolean not null default true,
  added_by   text,
  created_at timestamptz not null default now()
);

-- Event settings, one row. The public page and the registration rules read from here.
create table hk_settings (
  id         int primary key default 1 check (id = 1),
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

create table hk_registrations (
  id             uuid primary key default gen_random_uuid(),
  ref            text unique not null,
  user_id        uuid not null unique references hk_users (id),   -- one registration per Google account
  status         text not null default 'draft'
                 check (status in ('draft', 'submitted', 'waitlisted', 'confirmed', 'cancelled')),
  payment_status text not null default 'not_paid'
                 check (payment_status in ('not_paid', 'pending', 'under_review', 'approved', 'rejected', 'resubmit', 'refunded')),
  team_name      text,
  problem        text,
  fee_expected   int,
  draft          jsonb not null default '{}',                     -- form progress, saved as the student types
  is_demo        boolean not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  submitted_at   timestamptz,
  confirmed_at   timestamptz,
  cancelled_at   timestamptz,
  cancel_reason  text
);
-- A team name is reserved only once the registration is submitted (drafts don't hold it).
create unique index hk_reg_team_name on hk_registrations (lower(team_name), is_demo)
  where status in ('submitted', 'waitlisted', 'confirmed');
create index hk_reg_status on hk_registrations (is_demo, status, payment_status);

create table hk_members (
  id              uuid primary key default gen_random_uuid(),
  registration_id uuid not null references hk_registrations (id) on delete cascade,
  position        int not null check (position >= 0),               -- 0 = team leader (the signed-in student)
  name            text not null,
  email           text not null check (email = lower(email)),
  phone           text not null,
  college         text not null,
  branch          text not null,
  year            int not null check (year between 1 and 6),
  unique (registration_id, position)
);
create index hk_members_email on hk_members (email);

-- Private uploads (payment receipts, the official payment QR). Served only through authenticated endpoints.
-- ponytail: bytes live in Postgres; move to object storage (R2/S3) if the DB nears its size limit.
create table hk_files (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid references hk_users (id),
  kind       text not null check (kind in ('receipt', 'payment_qr')),
  mime       text not null,
  size       int not null,
  sha256     text not null,
  bytes      bytea not null,
  created_at timestamptz not null default now()
);

create table hk_payments (
  id              uuid primary key default gen_random_uuid(),
  registration_id uuid not null references hk_registrations (id) on delete cascade,
  file_id         uuid not null references hk_files (id),
  utr             text not null,
  claimed_amount  int not null check (claimed_amount > 0),
  paid_on         date not null,
  expected_amount int not null,
  status          text not null default 'pending'
                  check (status in ('pending', 'under_review', 'approved', 'rejected', 'resubmit', 'superseded', 'refunded')),
  flags           text[] not null default '{}',
  verified_amount int,
  notes           text,
  reason          text,
  decided_by      text,
  decided_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index hk_payments_utr on hk_payments (upper(utr));
create index hk_payments_reg on hk_payments (registration_id, created_at desc);
-- At most one approved payment per registration, even under simultaneous clicks.
create unique index hk_payments_one_approved on hk_payments (registration_id) where status = 'approved';

-- One entry pass per team member. The QR carries only `token`; `code` is the 8-character backup.
create table hk_passes (
  id              uuid primary key default gen_random_uuid(),
  registration_id uuid not null references hk_registrations (id) on delete cascade,
  member_id       uuid not null unique references hk_members (id) on delete cascade,
  token           text not null unique,
  code            char(8) not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  status          text not null default 'active' check (status in ('active', 'revoked')),
  revoked_reason  text,
  revoked_by      text,
  revoked_at      timestamptz,
  created_at      timestamptz not null default now()
);

create table hk_checkins (
  id             uuid primary key default gen_random_uuid(),
  pass_id        uuid not null references hk_passes (id) on delete cascade,
  gate           text not null,
  by_email       text not null,
  method         text not null check (method in ('qr', 'code', 'search')),
  created_at     timestamptz not null default now(),
  reversed_at    timestamptz,
  reversed_by    text,
  reverse_reason text
);
-- The database itself refuses a second live check-in for the same pass (two gates scanning at once).
create unique index hk_checkins_one_live on hk_checkins (pass_id) where reversed_at is null;

-- Side effects of approval (email, Sheets) with their own status, so a failure is retried without re-approving.
create table hk_jobs (
  id              uuid primary key default gen_random_uuid(),
  registration_id uuid not null references hk_registrations (id) on delete cascade,
  kind            text not null check (kind in ('approval_email', 'sheets')),
  status          text not null check (status in ('pending', 'ok', 'failed', 'mock')),
  attempts        int not null default 0,
  last_error      text,
  updated_at      timestamptz not null default now(),
  unique (registration_id, kind)
);

create table hk_email_log (
  id              bigserial primary key,
  registration_id uuid references hk_registrations (id) on delete cascade,
  to_email        text not null,
  subject         text not null,
  template        text not null,
  status          text not null check (status in ('sent', 'failed', 'mock')),
  error           text,
  provider_id     text,
  html            text,
  sent_by         text,
  created_at      timestamptz not null default now()
);
create index hk_email_log_reg on hk_email_log (registration_id, created_at desc);

create table hk_announcements (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  body       text not null,
  urgent     boolean not null default false,
  is_demo    boolean not null,
  created_by text not null,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);

create table hk_meta (
  key   text primary key,
  value jsonb not null
);

create table hk_audit (
  id              bigserial primary key,
  at              timestamptz not null default now(),
  actor           text not null,
  action          text not null,
  registration_id uuid,
  detail          jsonb
);
create index hk_audit_at on hk_audit (at desc);

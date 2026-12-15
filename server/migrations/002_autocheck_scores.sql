-- Automatic OCR pre-check result per payment (advisory; see server/receiptCheck.ts).
alter table hk_payments add column if not exists auto_check jsonb;

-- Judges score on paper; organisers type each judge's sheet in here. One row per team per judge.
create table if not exists hk_scores (
  id              uuid primary key default gen_random_uuid(),
  registration_id uuid not null references hk_registrations (id) on delete cascade,
  judge           text not null,
  scores          jsonb not null,           -- { "Innovation": 8, ... } keyed by the criteria in settings
  total           numeric not null,
  comment         text,
  entered_by      text not null,
  updated_at      timestamptz not null default now(),
  unique (registration_id, judge)
);

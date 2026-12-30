-- Ideathon round: a team pays a small entry fee and uploads an idea PPT/PDF; organisers shortlist,
-- and only shortlisted teams move to the hackathon stage and pay the hackathon fee.
-- Additive: existing registrations and payments become stage 'hackathon' and behave exactly as before.
alter table hk_registrations add column if not exists stage text not null default 'hackathon'
  check (stage in ('ideathon', 'hackathon'));
alter table hk_registrations add column if not exists idea_status text
  check (idea_status in ('pending', 'shortlisted', 'rejected'));        -- null = registered before the ideathon existed
alter table hk_registrations add column if not exists idea_file jsonb;   -- { key, name, size, mime, at }; the bytes live in object storage
alter table hk_registrations add column if not exists idea_score numeric;
alter table hk_registrations add column if not exists idea_notes text;
alter table hk_registrations add column if not exists idea_decided_by text;
alter table hk_registrations add column if not exists idea_decided_at timestamptz;
create index if not exists hk_reg_idea on hk_registrations (is_demo, idea_status) where idea_status is not null;

-- A shortlisted team ends up with two approved payments (ideathon fee, then hackathon fee): one per stage.
alter table hk_payments add column if not exists stage text not null default 'hackathon'
  check (stage in ('ideathon', 'hackathon'));
drop index if exists hk_payments_one_approved;
create unique index if not exists hk_payments_one_approved_stage on hk_payments (registration_id, stage) where status = 'approved';

-- Hostel bookings: one per team, with its own payment, kept apart from the team's registration fee and entry passes.
create table if not exists hk_stays (
  registration_id uuid primary key references hk_registrations (id) on delete cascade,
  room            text not null check (room in ('ac', 'non_ac')),
  nights          text[] not null check (cardinality(nights) between 1 and 3),   -- '2027-01-19' = the night of the 19th
  people          jsonb not null,                                                -- [{ id: member id, gender: male|female, food: veg|non_veg }]
  note            text,
  pay_status      text not null default 'not_paid' check (pay_status in ('not_paid', 'pending', 'approved', 'rejected')),
  amount          int,                                                           -- what was due when they paid
  file_id         uuid references hk_files (id),
  utr             text,
  claimed_amount  int,
  paid_on         date,
  pay_flags       text[] not null default '{}',
  pay_reason      text,
  decided_by      text,
  decided_at      timestamptz,
  allotment       text,                                                          -- room numbers etc. for this team
  allotted_by     text,
  allotted_at     timestamptz,                                                   -- hostel details emailed
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists hk_stays_utr on hk_stays (upper(utr)) where utr is not null;

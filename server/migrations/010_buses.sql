-- College bus choices: one row per team. The stops themselves are edited in the console and kept in hk_meta ('buses').
create table if not exists hk_buses (
  registration_id uuid primary key references hk_registrations (id) on delete cascade,
  people          jsonb not null,        -- [{ id: member id, am: stop id | 'none', pm: stop id | 'none' }]
  sent            text,                  -- exactly what the last email said, so a later change can be spotted
  sent_by         text,
  sent_at         timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

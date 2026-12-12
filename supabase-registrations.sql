-- HACK-INFI registrations — run once in Supabase → SQL Editor.
-- Stores each team + their UPI payment receipt. The council verifies payments
-- and emails teams from the /infinite admin portal. Only a logged-in admin can
-- read or change rows; anyone can submit a registration.

create table if not exists public.registrations (
  id          text primary key,
  team_name   text not null,
  leader_name text,
  leader_roll text,
  email       text,
  phone       text,
  branch      text,
  year        text,
  ps_id       text,
  idea_title  text,
  idea_desc   text,
  members     jsonb,
  fee         int,
  upi_ref     text,          -- UPI reference / UTR the student entered
  receipt     text,          -- compressed payment screenshot (data URL)
  paid        boolean default false,
  status      text default 'pending',   -- 'pending' | 'verified'
  created_at  timestamptz default now()
);

-- one team name, once (case-insensitive) — blocks duplicate team names.
create unique index if not exists registrations_team_name_lower
  on public.registrations (lower(team_name));

alter table public.registrations enable row level security;

-- Anyone can submit a registration (anon INSERT only), but never as already
-- paid/verified — only an admin can flip those.
drop policy if exists "anon can register" on public.registrations;
create policy "anon can register" on public.registrations
  for insert to anon with check (paid = false and status = 'pending');

-- Anon can't SELECT (PII), so the form asks this yes/no instead to block a
-- duplicate team name before the team pays.
create or replace function public.team_name_taken(n text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from registrations where lower(team_name) = lower(trim(n)));
$$;
grant execute on function public.team_name_taken(text) to anon, authenticated;

-- ...but only a logged-in admin can read the PII and verify payments.
drop policy if exists "admin can read" on public.registrations;
create policy "admin can read" on public.registrations
  for select to authenticated using (true);

drop policy if exists "admin can update" on public.registrations;
create policy "admin can update" on public.registrations
  for update to authenticated using (true) with check (true);

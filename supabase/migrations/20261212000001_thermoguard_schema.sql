-- THERMOGUARD Supabase Schema
-- Applied automatically via Supabase GitHub integration or manually in SQL Editor.

create table if not exists public.telemetry_settings (
  id integer primary key default 1 check (id = 1),
  warning_c double precision not null default 27.0,
  critical_c double precision not null default 32.0,
  live_enabled boolean not null default true,
  refresh_ms integer not null default 2000 check (refresh_ms in (2000, 5000, 10000)),
  updated_at timestamptz not null default now()
);

insert into public.telemetry_settings (id, warning_c, critical_c, live_enabled, refresh_ms)
values (1, 27.0, 32.0, true, 2000)
on conflict (id) do nothing;

create table if not exists public.telemetry_rec_decisions (
  id text primary key,
  decision text not null check (decision in ('pending', 'acknowledged', 'dismissed')),
  updated_at timestamptz not null default now()
);

create table if not exists public.telemetry_read_alerts (
  id text primary key,
  read_at timestamptz not null default now()
);

create table if not exists public.telemetry_snapshots (
  id bigint generated always as identity primary key,
  recorded_at timestamptz not null default now(),
  date_key text not null,
  rack_id text not null,
  row_code text not null,
  zone text not null,
  temperature_c double precision not null,
  power_kw double precision not null,
  airflow_m_s double precision not null,
  status text not null check (status in ('NORMAL', 'WARNING', 'CRITICAL'))
);

create index if not exists idx_telemetry_snapshots_date_recorded
  on public.telemetry_snapshots (date_key, recorded_at desc);

create table if not exists public.operators (
  email text primary key,
  password_hash text not null,
  name text not null,
  initials text not null,
  role text not null,
  facility text not null default 'DC-01',
  created_at timestamptz not null default now()
);

-- Manage operators via Supabase Auth (Authentication -> Users) or insert SHA-256(email:password) hashes manually:
-- insert into public.operators (email, password_hash, name, initials, role, facility)
-- values ('operator@example.com', encode(sha256('operator@example.com:your-strong-password'), 'hex'), 'Operator Name', 'ON', 'Facility Engineer', 'DC-01');

-- Enable Row Level Security (service role bypasses RLS; public anon has no direct access)
alter table public.telemetry_settings enable row level security;
alter table public.telemetry_rec_decisions enable row level security;
alter table public.telemetry_read_alerts enable row level security;
alter table public.telemetry_snapshots enable row level security;
alter table public.operators enable row level security;


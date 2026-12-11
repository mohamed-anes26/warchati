-- ورشتي: مخطط قاعدة بيانات Supabase
-- نفّذ الملف كاملاً من Supabase Dashboard > SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.workers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.work_periods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  start_date date not null,
  end_date date not null,
  created_at timestamptz not null default now(),
  constraint valid_period_dates check (end_date >= start_date)
);

create table if not exists public.production_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_id uuid not null references public.work_periods(id) on delete cascade,
  worker_id uuid not null references public.workers(id) on delete restrict,
  work_date date not null,
  boxes integer not null check (boxes > 0),
  created_at timestamptz not null default now(),
  constraint unique_worker_daily_entry unique (user_id, period_id, worker_id, work_date)
);

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  box_price integer not null default 550 check (box_price > 0),
  updated_at timestamptz not null default now()
);

alter table public.workers enable row level security;
alter table public.work_periods enable row level security;
alter table public.production_entries enable row level security;
alter table public.user_settings enable row level security;

drop policy if exists "owner manages workers" on public.workers;
create policy "owner manages workers" on public.workers for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "owner manages periods" on public.work_periods;
create policy "owner manages periods" on public.work_periods for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "owner manages entries" on public.production_entries;
create policy "owner manages entries" on public.production_entries for all to authenticated using (auth.uid() = user_id) with check (
  auth.uid() = user_id
  and exists (select 1 from public.workers w where w.id = worker_id and w.user_id = auth.uid())
  and exists (select 1 from public.work_periods p where p.id = period_id and p.user_id = auth.uid())
);
drop policy if exists "owner manages settings" on public.user_settings;
create policy "owner manages settings" on public.user_settings for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists workers_user_id_idx on public.workers(user_id);
create index if not exists periods_user_id_dates_idx on public.work_periods(user_id, start_date desc);
create index if not exists entries_period_date_idx on public.production_entries(period_id, work_date desc);
create index if not exists entries_user_id_idx on public.production_entries(user_id);

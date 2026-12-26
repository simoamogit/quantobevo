-- ============================================================================
-- Migrazione iniziale: Quanto bevo?
-- Database: Supabase PostgreSQL
-- Fuso orario giornate: Europe/Rome
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. Profili utente
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  daily_goal_ml integer not null default 2000 check (daily_goal_ml between 250 and 10000),
  timezone text not null default 'Europe/Rome',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Registrazioni acqua giornaliera
create table if not exists public.water_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  amount_ml integer not null check (amount_ml between 1 and 10000),
  logged_at timestamptz not null default now(),
  local_date date not null default ((now() at time zone 'Europe/Rome')::date),
  note text check (note is null or char_length(note) <= 120),
  client_request_id uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists water_logs_user_req_idx
  on public.water_logs (user_id, client_request_id)
  where client_request_id is not null;

create index if not exists water_logs_user_date_idx
  on public.water_logs (user_id, local_date desc, logged_at desc);

-- 3. Pod Air Up (attivo e storico)
create table if not exists public.pods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null default 'Pod Air Up' check (char_length(name) between 1 and 60),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint pods_ended_after_start check (ended_at is null or ended_at >= started_at),
  constraint pods_active_has_no_end check ((is_active = true and ended_at is null) or (is_active = false and ended_at is not null))
);

-- Garantisce al massimo UN pod attivo per ogni utente
create unique index if not exists pods_one_active_per_user_idx
  on public.pods (user_id)
  where is_active = true;

create index if not exists pods_user_started_idx
  on public.pods (user_id, started_at desc);

-- 4. Registrazioni consumo dei pod Air Up (separate dall'acqua totale)
create table if not exists public.pod_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  pod_id uuid not null references public.pods (id) on delete restrict,
  amount_ml integer not null check (amount_ml between 1 and 10000),
  logged_at timestamptz not null default now(),
  local_date date not null default ((now() at time zone 'Europe/Rome')::date),
  note text check (note is null or char_length(note) <= 120),
  client_request_id uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists pod_logs_user_req_idx
  on public.pod_logs (user_id, client_request_id)
  where client_request_id is not null;

create index if not exists pod_logs_user_date_idx
  on public.pod_logs (user_id, local_date desc, logged_at desc);

create index if not exists pod_logs_pod_idx
  on public.pod_logs (pod_id, logged_at desc);

-- ============================================================================
-- Funzione di supporto per mantenere aggiornato local_date su Europe/Rome
-- ============================================================================
create or replace function public.sync_rome_local_date()
returns trigger
language plpgsql
as $$
begin
  new.local_date := (new.logged_at at time zone 'Europe/Rome')::date;
  return new;
end;
$$;

drop trigger if exists trg_water_logs_local_date on public.water_logs;
create trigger trg_water_logs_local_date
  before insert or update of logged_at on public.water_logs
  for each row execute function public.sync_rome_local_date();

drop trigger if exists trg_pod_logs_local_date on public.pod_logs;
create trigger trg_pod_logs_local_date
  before insert or update of logged_at on public.pod_logs
  for each row execute function public.sync_rome_local_date();

-- ============================================================================
-- Trigger creazione profilo e primo pod attivo alla registrazione utente
-- ============================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;

  insert into public.pods (user_id, name, is_active, started_at)
  values (new.id, 'Pod Air Up #1', true, now())
  on conflict do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================================
-- RPC atomica: cambio pod senza perdere lo storico (security invoker -> usa RLS)
-- ============================================================================
create or replace function public.change_active_pod(p_name text default null)
returns public.pods
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_now timestamptz := now();
  v_clean_name text;
  v_new_pod public.pods;
  v_next_num integer;
begin
  if v_user_id is null then
    raise exception 'Utente non autenticato' using errcode = '42501';
  end if;

  update public.pods
     set is_active = false,
         ended_at = v_now
   where user_id = v_user_id
     and is_active = true;

  v_clean_name := nullif(btrim(coalesce(p_name, '')), '');
  if v_clean_name is null then
    select count(*) + 1 into v_next_num from public.pods where user_id = v_user_id;
    v_clean_name := 'Pod Air Up #' || v_next_num::text;
  end if;

  if char_length(v_clean_name) > 60 then
    v_clean_name := left(v_clean_name, 60);
  end if;

  insert into public.pods (user_id, name, started_at, is_active)
  values (v_user_id, v_clean_name, v_now, true)
  returning * into v_new_pod;

  return v_new_pod;
end;
$$;

grant execute on function public.change_active_pod(text) to authenticated;

-- ============================================================================
-- Sicurezza: Row Level Security (RLS)
-- Ogni utente può leggere e modificare ESCLUSIVAMENTE i propri dati.
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.water_logs enable row level security;
alter table public.pods enable row level security;
alter table public.pod_logs enable row level security;

-- PROFILES
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- WATER_LOGS
drop policy if exists "water_logs_select_own" on public.water_logs;
create policy "water_logs_select_own" on public.water_logs
  for select using (auth.uid() = user_id);

drop policy if exists "water_logs_insert_own" on public.water_logs;
create policy "water_logs_insert_own" on public.water_logs
  for insert with check (auth.uid() = user_id);

drop policy if exists "water_logs_update_own" on public.water_logs;
create policy "water_logs_update_own" on public.water_logs
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "water_logs_delete_own" on public.water_logs;
create policy "water_logs_delete_own" on public.water_logs
  for delete using (auth.uid() = user_id);

-- PODS
drop policy if exists "pods_select_own" on public.pods;
create policy "pods_select_own" on public.pods
  for select using (auth.uid() = user_id);

drop policy if exists "pods_insert_own" on public.pods;
create policy "pods_insert_own" on public.pods
  for insert with check (auth.uid() = user_id);

drop policy if exists "pods_update_own" on public.pods;
create policy "pods_update_own" on public.pods
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "pods_delete_own" on public.pods;
create policy "pods_delete_own" on public.pods
  for delete using (auth.uid() = user_id);

-- POD_LOGS (verifica anche che il pod appartenga all'utente!)
drop policy if exists "pod_logs_select_own" on public.pod_logs;
create policy "pod_logs_select_own" on public.pod_logs
  for select using (auth.uid() = user_id);

drop policy if exists "pod_logs_insert_own" on public.pod_logs;
create policy "pod_logs_insert_own" on public.pod_logs
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.pods p
      where p.id = pod_id and p.user_id = auth.uid()
    )
  );

drop policy if exists "pod_logs_update_own" on public.pod_logs;
create policy "pod_logs_update_own" on public.pod_logs
  for update using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.pods p
      where p.id = pod_id and p.user_id = auth.uid()
    )
  );

drop policy if exists "pod_logs_delete_own" on public.pod_logs;
create policy "pod_logs_delete_own" on public.pod_logs
  for delete using (auth.uid() = user_id);

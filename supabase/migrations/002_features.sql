-- ============================================================================
-- Migrazione 002: Obiettivi, preferenze, note giornaliere, inventario pod,
-- valutazioni pod ed eliminazione sicura account.
-- Esegui in Supabase SQL Editor (idempotente: sicura da rilanciare).
-- ============================================================================

-- 1. Estensione profilo utente (obiettivi, fascia oraria, preset rapidi, soglia pod)
alter table public.profiles
  add column if not exists bottle_ml integer not null default 650 check (bottle_ml between 100 and 3000),
  add column if not exists quick_amounts integer[] not null default array[150, 250, 500, 750],
  add column if not exists day_start_hour integer not null default 8 check (day_start_hour between 0 and 23),
  add column if not exists day_end_hour integer not null default 23 check (day_end_hour between 0 and 23),
  add column if not exists pod_target_ml integer not null default 5000 check (pod_target_ml between 500 and 20000);

-- 2. Valutazione e note chiusura sui pod Air Up
alter table public.pods
  add column if not exists rating integer check (rating is null or (rating between 1 and 5)),
  add column if not exists note text check (note is null or char_length(note) <= 240);

-- 3. Note giornaliere brevi (contesto giornata)
create table if not exists public.daily_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  local_date date not null,
  note text not null default '' check (char_length(note) <= 240),
  updated_at timestamptz not null default now(),
  unique (user_id, local_date)
);

create index if not exists daily_notes_user_date_idx
  on public.daily_notes (user_id, local_date desc);

alter table public.daily_notes enable row level security;

drop policy if exists "daily_notes_select_own" on public.daily_notes;
create policy "daily_notes_select_own" on public.daily_notes
  for select using (auth.uid() = user_id);

drop policy if exists "daily_notes_insert_own" on public.daily_notes;
create policy "daily_notes_insert_own" on public.daily_notes
  for insert with check (auth.uid() = user_id);

drop policy if exists "daily_notes_update_own" on public.daily_notes;
create policy "daily_notes_update_own" on public.daily_notes
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "daily_notes_delete_own" on public.daily_notes;
create policy "daily_notes_delete_own" on public.daily_notes
  for delete using (auth.uid() = user_id);

-- 4. Scorta / inventario pod a casa per gusto
create table if not exists public.pod_inventory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  flavor_name text not null check (char_length(flavor_name) between 1 and 60),
  quantity integer not null default 1 check (quantity between 0 and 999),
  updated_at timestamptz not null default now()
);

create unique index if not exists pod_inventory_user_flavor_idx
  on public.pod_inventory (user_id, lower(flavor_name));

alter table public.pod_inventory enable row level security;

drop policy if exists "pod_inventory_select_own" on public.pod_inventory;
create policy "pod_inventory_select_own" on public.pod_inventory
  for select using (auth.uid() = user_id);

drop policy if exists "pod_inventory_insert_own" on public.pod_inventory;
create policy "pod_inventory_insert_own" on public.pod_inventory
  for insert with check (auth.uid() = user_id);

drop policy if exists "pod_inventory_update_own" on public.pod_inventory;
create policy "pod_inventory_update_own" on public.pod_inventory
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "pod_inventory_delete_own" on public.pod_inventory;
create policy "pod_inventory_delete_own" on public.pod_inventory
  for delete using (auth.uid() = user_id);

-- 5. Aggiorna RPC change_active_pod per salvare rating/nota sul pod chiuso
create or replace function public.change_active_pod_v2(
  p_name text default null,
  p_prev_rating integer default null,
  p_prev_note text default null
)
returns public.pods
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_now timestamptz := now();
  v_clean_name text;
  v_clean_note text;
  v_new_pod public.pods;
  v_next_num integer;
begin
  if v_user_id is null then
    raise exception 'Utente non autenticato' using errcode = '42501';
  end if;

  if p_prev_rating is not null and (p_prev_rating < 1 or p_prev_rating > 5) then
    raise exception 'Valutazione non valida';
  end if;

  v_clean_note := nullif(btrim(coalesce(p_prev_note, '')), '');
  if v_clean_note is not null and char_length(v_clean_note) > 240 then
    v_clean_note := left(v_clean_note, 240);
  end if;

  update public.pods
     set is_active = false,
         ended_at = v_now,
         rating = coalesce(p_prev_rating, rating),
         note = coalesce(v_clean_note, note)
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

grant execute on function public.change_active_pod_v2(text, integer, text) to authenticated;

-- 6. RPC atomica: riapri l'ultimo pod archiviato (in caso di cambio per errore)
create or replace function public.reopen_pod(p_pod_id uuid)
returns public.pods
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_now timestamptz := now();
  v_target public.pods;
begin
  if v_user_id is null then
    raise exception 'Utente non autenticato' using errcode = '42501';
  end if;

  select * into v_target
    from public.pods
   where id = p_pod_id and user_id = v_user_id;

  if not found then
    raise exception 'Pod non trovato';
  end if;

  update public.pods
     set is_active = false,
         ended_at = v_now
   where user_id = v_user_id
     and is_active = true
     and id <> p_pod_id;

  update public.pods
     set is_active = true,
         ended_at = null
   where id = p_pod_id
     and user_id = v_user_id
  returning * into v_target;

  return v_target;
end;
$$;

grant execute on function public.reopen_pod(uuid) to authenticated;

-- 7. RPC sicura: elimina definitivamente il proprio account e tutti i dati collegati
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Utente non autenticato' using errcode = '42501';
  end if;

  delete from auth.users where id = v_user_id;
end;
$$;

revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;

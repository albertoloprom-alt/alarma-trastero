-- Alarma del trastero. Vive en el mismo proyecto de Supabase que Carga Kia VBI (comparte login,
-- miembros con public.is_member() y la tabla app_secrets).

create extension if not exists pgcrypto with schema extensions;

-- Estado actual (lo escribe la Raspberry Pi en cada sincronización)
create table if not exists public.alarm_state (
  id smallint primary key default 1 check (id = 1),
  mode text not null default 'disarmed' check (mode in ('disarmed', 'arming', 'armed', 'entry', 'alarm')),
  mode_since timestamptz not null default now(),
  changed_by text,
  sensors jsonb not null default '{}'::jsonb,   -- {door:'closed'|'open', motion:bool, tamper:bool}
  siren_on boolean not null default false,
  on_battery boolean,
  battery_pct smallint,
  last_seen timestamptz,
  device_version text,
  simulated boolean not null default false,
  offline_notified_at timestamptz,
  last_media text
);
insert into public.alarm_state (id) values (1) on conflict do nothing;

-- Órdenes de la app a la Pi
create table if not exists public.alarm_commands (
  id bigserial primary key,
  action text not null check (action in ('arm', 'disarm', 'siren_off', 'siren_test', 'snapshot', 'sim_door', 'sim_motion', 'sim_tamper', 'sim_power')),
  created_by text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  done_at timestamptz,
  result text
);
create index if not exists alarm_commands_pending_idx on public.alarm_commands (created_at) where delivered_at is null;

-- Historial
create table if not exists public.alarm_events (
  id bigserial primary key,
  at timestamptz not null default now(),
  kind text not null,
  detail text,
  by text,
  media text[] not null default '{}'
);
create index if not exists alarm_events_at_idx on public.alarm_events (at desc);

-- Ajustes
create table if not exists public.alarm_settings (
  id smallint primary key default 1 check (id = 1),
  exit_delay smallint not null default 30 check (exit_delay between 0 and 300),
  entry_delay smallint not null default 20 check (entry_delay between 0 and 300),
  siren_seconds smallint not null default 180 check (siren_seconds between 0 and 900),
  siren_enabled boolean not null default true,
  notify_door_disarmed boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into public.alarm_settings (id) values (1) on conflict do nothing;

-- Suscripciones a avisos de esta app (distintas de las de Carga Kia VBI: otro dominio)
create table if not exists public.alarm_push_subscriptions (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

alter table public.alarm_state enable row level security;
alter table public.alarm_commands enable row level security;
alter table public.alarm_events enable row level security;
alter table public.alarm_settings enable row level security;
alter table public.alarm_push_subscriptions enable row level security;
revoke all on table public.alarm_state, public.alarm_commands, public.alarm_events, public.alarm_settings, public.alarm_push_subscriptions from anon;

create policy "miembros leen" on public.alarm_state for select to authenticated using ((select public.is_member()));
create policy "miembros leen" on public.alarm_commands for select to authenticated using ((select public.is_member()));
create policy "miembros leen" on public.alarm_events for select to authenticated using ((select public.is_member()));
create policy "miembros leen" on public.alarm_settings for select to authenticated using ((select public.is_member()));
create policy "miembros gestionan sus avisos" on public.alarm_push_subscriptions for all to authenticated
  using ((select public.is_member()) and user_id = (select auth.uid()))
  with check ((select public.is_member()) and user_id = (select auth.uid()));

-- Fotos y vídeos (privados; la app genera enlaces temporales)
insert into storage.buckets (id, name, public) values ('alarm-media', 'alarm-media', false) on conflict (id) do nothing;

/**
 * Sincronización de la Raspberry Pi (cada pocos segundos). Se identifica con su clave de dispositivo,
 * de la que solo se guarda la huella (app_secrets.alarm_device_key_hash). Guarda el estado, marca las
 * órdenes cumplidas y devuelve las órdenes pendientes y los ajustes.
 */
create or replace function public.alarm_device_sync(p_key text, p_state jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_cmds jsonb;
  v_settings jsonb;
  v_ack jsonb;
begin
  select value into v_hash from public.app_secrets where name = 'alarm_device_key_hash';
  if v_hash is null or encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex') <> v_hash then
    raise exception 'clave de dispositivo no válida' using errcode = '28000';
  end if;

  update public.alarm_state set
    mode = coalesce(p_state->>'mode', mode),
    mode_since = case when p_state->>'mode' is distinct from mode then now() else mode_since end,
    changed_by = case when p_state->>'mode' is distinct from mode then coalesce(p_state->>'changed_by', changed_by) else changed_by end,
    sensors = coalesce(p_state->'sensors', sensors),
    siren_on = coalesce((p_state->>'siren_on')::boolean, siren_on),
    on_battery = (p_state->>'on_battery')::boolean,
    battery_pct = (p_state->>'battery_pct')::smallint,
    device_version = coalesce(p_state->>'version', device_version),
    simulated = coalesce((p_state->>'simulated')::boolean, simulated),
    last_seen = now()
  where id = 1;

  for v_ack in select * from jsonb_array_elements(coalesce(p_state->'acks', '[]'::jsonb)) loop
    update public.alarm_commands set done_at = now(), result = left(v_ack->>'result', 200)
    where id = (v_ack->>'id')::bigint and done_at is null;
  end loop;

  with pending as (
    update public.alarm_commands set delivered_at = now()
    where delivered_at is null and created_at > now() - interval '10 minutes'
    returning id, action, created_by
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'action', action, 'by', created_by) order by id), '[]'::jsonb)
  into v_cmds from pending;

  select to_jsonb(s) - 'id' - 'updated_at' - 'updated_by' into v_settings from public.alarm_settings s where id = 1;

  return jsonb_build_object('commands', v_cmds, 'settings', v_settings, 'server_time', now());
end;
$$;
revoke all on function public.alarm_device_sync(text, jsonb) from public;
grant execute on function public.alarm_device_sync(text, jsonb) to anon, authenticated;

-- Vigilancia: cada minuto la base de datos llama a la app para avisar si la Pi deja de conectar.
select cron.unschedule('alarma-vigilancia') where exists (select 1 from cron.job where jobname = 'alarma-vigilancia');
select cron.schedule(
  'alarma-vigilancia',
  '* * * * *',
  $$ select net.http_get(
       url := 'https://alarma-trastero.vercel.app/api/vigilancia',
       headers := jsonb_build_object('x-cron-secret', (select value from public.app_secrets where name = 'cron')),
       timeout_milliseconds := 20000
     ) $$
);

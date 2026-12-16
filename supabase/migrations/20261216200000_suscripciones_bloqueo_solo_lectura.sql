-- Suscripciones, etapa 3: bloqueo real de «solo lectura» (y de «suspendida»).
-- Un negocio en solo lectura ve todos sus datos pero no puede cargar, modificar ni borrar turnos, cobros, caja,
-- clientes, catálogo, equipo, gastos, liquidaciones, fichajes ni señas; tampoco se pueden reservar turnos en su
-- página pública. Se sigue pudiendo iniciar sesión, ver todo, usar Mi suscripción y escribir a soporte (Clippi).
-- Vale igual para todo negocio y sucursal, actuales y futuros (los nuevos entran automáticamente).
--
-- Cómo funciona:
--  · negocio_bloqueos: lista de negocios bloqueados hoy. Se recalcula sola cada hora, y al instante cuando Clippr
--    registra/anula un cobro, agrega/quita una condición o cambia los precios.
--  · Un disparador en cada tabla operativa rechaza la escritura si el negocio está en la lista. Solo frena a las
--    personas (sesiones de la app y la página pública); los procesos automáticos (recordatorios) no se frenan.
--  · Nada se borra: al renovar, el negocio sale de la lista y todo sigue como estaba.

create table public.negocio_bloqueos (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  estado text not null check (estado in ('solo_lectura', 'suspendida')),
  desde timestamptz not null default now()
);
alter table public.negocio_bloqueos enable row level security;
revoke all on public.negocio_bloqueos from public, anon, authenticated;

create or replace function public._refrescar_bloqueo(p_business uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_estado text;
begin
  v_estado := public._suscripcion_estado(p_business)->>'estado';
  if v_estado in ('solo_lectura', 'suspendida') then
    insert into negocio_bloqueos (business_id, estado) values (p_business, v_estado)
    on conflict (business_id) do update set estado = excluded.estado
      where negocio_bloqueos.estado is distinct from excluded.estado;
  else
    delete from negocio_bloqueos where business_id = p_business;
  end if;
end $$;

create or replace function public.refrescar_bloqueos_todos()
returns int language plpgsql volatile security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from businesses loop
    perform public._refrescar_bloqueo(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._refrescar_bloqueo(uuid), public.refrescar_bloqueos_todos() from public, anon, authenticated;

-- Recalcular al instante ante cada acción comercial de Clippr.
create or replace function public._bloqueo_por_cambio_comercial()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'clippr_config_comercial' then
    perform public.refrescar_bloqueos_todos();
  else
    perform public._refrescar_bloqueo(coalesce(new.business_id, old.business_id));
  end if;
  return null;
end $$;
create trigger bloqueo_cobros after insert or update or delete on public.suscripcion_cobros
  for each row execute function public._bloqueo_por_cambio_comercial();
create trigger bloqueo_condiciones after insert or update or delete on public.negocio_condiciones
  for each row execute function public._bloqueo_por_cambio_comercial();
create trigger bloqueo_config after insert on public.clippr_config_comercial
  for each statement execute function public._bloqueo_por_cambio_comercial();

-- Rechazo de escrituras en las tablas operativas.
create or replace function public._rechazar_si_solo_lectura()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_business uuid;
begin
  -- Solo personas (app y página pública). Procesos internos sin sesión (recordatorios, tareas programadas) siguen.
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  v_business := case when tg_op = 'DELETE' then old.business_id else new.business_id end;
  if v_business is not null and exists (select 1 from negocio_bloqueos b where b.business_id = v_business) then
    raise exception using
      errcode = 'P0001',
      message = case when auth.role() = 'anon'
                     then 'Este negocio no está tomando reservas en línea por el momento.'
                     else 'Cuenta en solo lectura: la suscripción está vencida. Renovala desde Configuración → Mi suscripción para volver a operar.' end,
      hint = 'cuenta_solo_lectura';
  end if;
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'appointments', 'payments', 'clients', 'price_catalog', 'employees', 'branches',
    'expenses', 'cash_movements', 'caja_cierres', 'cash_sessions',
    'settlement_runs', 'settlement_payments', 'professional_advances',
    'appointment_deposits', 'recurring_series', 'stock_movements',
    'finance_movements', 'business_movements', 'team_invitations', 'work_sessions',
    'fixed_expense_payments', 'payable_expenses', 'reviews'
  ] loop
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = t and column_name = 'business_id') then
      execute format('create trigger zz_solo_lectura before insert or update or delete on public.%I
                      for each row execute function public._rechazar_si_solo_lectura()', t);
    end if;
  end loop;
end $$;

-- Recalcular cada hora (cambio de día en cualquier zona horaria). En entornos sin pg_cron se omite.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('suscripciones-bloqueos', '5 * * * *', 'select public.refrescar_bloqueos_todos()');
  end if;
end $$;

select public.refrescar_bloqueos_todos();

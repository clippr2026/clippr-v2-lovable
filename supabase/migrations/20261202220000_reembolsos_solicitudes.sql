-- Solicitudes de reembolso de la suscripción a Clippr. Cada una recibe una referencia (RB-AAMM-XXXXX) para consultarla.
-- Solo el propietario del negocio puede pedirlas y verlas; el panel de Clippr las gestiona. No se guardan datos de tarjetas.
-- Nadie escribe en la tabla directamente: solo las funciones de abajo.

create table if not exists public.reembolsos_solicitudes (
  id uuid primary key default gen_random_uuid(),
  referencia text not null unique,
  business_id uuid not null,
  user_id uuid not null,
  motivo text not null check (motivo in ('cobro_duplicado', 'importe_incorrecto', 'cobro_tras_cancelacion', 'falla_grave', 'arrepentimiento', 'otro')),
  detalle text not null default '' check (length(detalle) <= 1000),
  estado text not null default 'recibida' check (estado in ('recibida', 'en_revision', 'aprobada', 'rechazada', 'iniciada', 'acreditada')),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists reembolsos_solicitudes_negocio_idx on public.reembolsos_solicitudes (business_id, creado_en desc);

alter table public.reembolsos_solicitudes enable row level security;
revoke all on public.reembolsos_solicitudes from anon, authenticated;
grant select on public.reembolsos_solicitudes to authenticated;
drop policy if exists reembolsos_del_propietario on public.reembolsos_solicitudes;
create policy reembolsos_del_propietario on public.reembolsos_solicitudes for select to authenticated using (public.clippr_es_dueno(business_id));

create or replace function public.solicitar_reembolso(p_business uuid, p_motivo text, p_detalle text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ref text;
  v_alfabeto constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_fila public.reembolsos_solicitudes;
begin
  if auth.uid() is null then raise exception 'sin_sesion'; end if;
  if not public.clippr_es_dueno(p_business) then raise exception 'sin_permiso'; end if;
  if p_motivo not in ('cobro_duplicado', 'importe_incorrecto', 'cobro_tras_cancelacion', 'falla_grave', 'arrepentimiento', 'otro') then raise exception 'motivo_invalido'; end if;
  if length(coalesce(p_detalle, '')) > 1000 then raise exception 'detalle_largo'; end if;
  -- Para que no se llene de pedidos: hasta 5 sin resolver por negocio.
  if (select count(*) from public.reembolsos_solicitudes where business_id = p_business and estado in ('recibida', 'en_revision')) >= 5 then
    raise exception 'demasiadas_abiertas';
  end if;
  loop
    v_ref := 'RB-' || to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'YYMM') || '-' ||
      (select string_agg(substr(v_alfabeto, 1 + floor(random() * length(v_alfabeto))::int, 1), '') from generate_series(1, 5));
    exit when not exists (select 1 from public.reembolsos_solicitudes where referencia = v_ref);
  end loop;
  insert into public.reembolsos_solicitudes (referencia, business_id, user_id, motivo, detalle)
    values (v_ref, p_business, auth.uid(), p_motivo, coalesce(p_detalle, ''))
    returning * into v_fila;
  return jsonb_build_object('referencia', v_fila.referencia, 'estado', v_fila.estado, 'creado_en', v_fila.creado_en);
end $$;
revoke all on function public.solicitar_reembolso(uuid, text, text) from public, anon;
grant execute on function public.solicitar_reembolso(uuid, text, text) to authenticated;

create or replace function public.mis_reembolsos(p_business uuid)
returns table (referencia text, motivo text, estado text, creado_en timestamptz)
language sql stable security definer set search_path = public as $$
  select r.referencia, r.motivo, r.estado, r.creado_en
    from public.reembolsos_solicitudes r
   where r.business_id = p_business and public.clippr_es_dueno(p_business)
   order by r.creado_en desc limit 50;
$$;
revoke all on function public.mis_reembolsos(uuid) from public, anon;
grant execute on function public.mis_reembolsos(uuid) to authenticated;

-- Panel de Clippr.
create or replace function public.reembolsos_bandeja()
returns table (referencia text, negocio text, usuario text, motivo text, detalle text, estado text, creado_en timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  return query
    select r.referencia, b.name::text, (select u.email::text from auth.users u where u.id = r.user_id), r.motivo, r.detalle, r.estado, r.creado_en
      from public.reembolsos_solicitudes r left join public.businesses b on b.id = r.business_id
     order by (r.estado in ('recibida', 'en_revision')) desc, r.creado_en desc limit 200;
end $$;
revoke all on function public.reembolsos_bandeja() from public, anon;
grant execute on function public.reembolsos_bandeja() to authenticated;

create or replace function public.reembolso_cambiar_estado(p_referencia text, p_estado text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if p_estado not in ('recibida', 'en_revision', 'aprobada', 'rechazada', 'iniciada', 'acreditada') then raise exception 'estado_invalido'; end if;
  update public.reembolsos_solicitudes set estado = p_estado, actualizado_en = now() where referencia = p_referencia;
end $$;
revoke all on function public.reembolso_cambiar_estado(text, text) from public, anon;
grant execute on function public.reembolso_cambiar_estado(text, text) to authenticated;

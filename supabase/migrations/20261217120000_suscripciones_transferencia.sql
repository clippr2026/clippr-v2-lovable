-- Suscripciones: pago por transferencia con aviso «Ya transferí».
-- Clippr carga sus datos de transferencia en el panel; el dueño (o admin general) de cada negocio los ve en
-- Mi suscripción, transfiere y avisa. El aviso aparece en Panel Clippr → Negocios, donde se registra como cobro
-- (con la misma función de siempre) o se descarta con motivo. Vale igual para todo negocio.

create table public.clippr_datos_transferencia (
  id boolean primary key default true check (id),
  titular text,
  cuit text,
  banco text,
  cbu text,
  alias text,
  instrucciones text,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.clippr_datos_transferencia (id) values (true);

create table public.suscripcion_avisos_pago (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  monto numeric(12,2) not null check (monto > 0),
  meses int not null default 1 check (meses between 1 and 24),
  referencia text,
  nota text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'registrado', 'descartado')),
  cobro_id uuid references public.suscripcion_cobros(id),
  motivo text,
  creado_por uuid,
  created_at timestamptz not null default now(),
  resuelto_por uuid,
  resuelto_at timestamptz
);
create unique index suscripcion_avisos_un_pendiente on public.suscripcion_avisos_pago (business_id) where estado = 'pendiente';

alter table public.clippr_datos_transferencia enable row level security;
alter table public.suscripcion_avisos_pago enable row level security;
revoke all on public.clippr_datos_transferencia, public.suscripcion_avisos_pago from public, anon, authenticated;

-- Dueño o administrador general del negocio (quienes ven Mi suscripción).
create or replace function public._es_propietario_negocio(p_business uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from businesses b where b.id = p_business and b.owner_id = auth.uid())
      or exists (select 1 from profiles p where p.id = auth.uid() and p.business_id = p_business
                   and p.role in ('owner', 'admin_general') and not public.clippr_acceso_revocado(p_business))
$$;
revoke all on function public._es_propietario_negocio(uuid) from public, anon, authenticated;

-- ── Mi suscripción: datos para transferir y aviso pendiente ──
create or replace function public.mi_suscripcion_pago_v1(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public._es_propietario_negocio(p_business) then raise exception 'sin_permiso'; end if;
  return jsonb_build_object(
    'transferencia', (select jsonb_build_object('titular', t.titular, 'cuit', t.cuit, 'banco', t.banco, 'cbu', t.cbu,
                        'alias', t.alias, 'instrucciones', t.instrucciones,
                        'cargados', coalesce(nullif(btrim(t.cbu), ''), nullif(btrim(t.alias), '')) is not null)
                      from clippr_datos_transferencia t),
    'aviso', (select jsonb_build_object('id', a.id, 'monto', a.monto, 'meses', a.meses, 'referencia', a.referencia, 'fecha', a.created_at)
                from suscripcion_avisos_pago a where a.business_id = p_business and a.estado = 'pendiente'));
end $$;

create or replace function public.suscripcion_avisar_pago_v1(p_business uuid, p_monto numeric, p_meses int, p_referencia text default null, p_nota text default null)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public._es_propietario_negocio(p_business) then raise exception 'sin_permiso'; end if;
  if p_monto is null or p_monto <= 0 then raise exception 'monto_invalido'; end if;
  if p_meses is null or p_meses < 1 or p_meses > 24 then raise exception 'meses_invalidos'; end if;
  if exists (select 1 from suscripcion_avisos_pago where business_id = p_business and estado = 'pendiente') then
    raise exception 'aviso_pendiente';
  end if;
  insert into suscripcion_avisos_pago (business_id, monto, meses, referencia, nota, creado_por)
  values (p_business, p_monto, p_meses, nullif(btrim(coalesce(p_referencia, '')), ''), nullif(btrim(coalesce(p_nota, '')), ''), auth.uid())
  returning id into v_id;
  insert into suscripcion_historial (business_id, accion, detalle, admin_id)
  values (p_business, 'aviso_pago', jsonb_build_object('aviso_id', v_id, 'monto', p_monto, 'meses', p_meses, 'referencia', p_referencia), auth.uid());
  return v_id;
end $$;

revoke all on function public.mi_suscripcion_pago_v1(uuid), public.suscripcion_avisar_pago_v1(uuid, numeric, int, text, text) from public, anon;
grant execute on function public.mi_suscripcion_pago_v1(uuid), public.suscripcion_avisar_pago_v1(uuid, numeric, int, text, text) to authenticated;

-- ── Panel Clippr ──
create or replace function public.admin_avisos_pago_v1()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  return jsonb_build_object(
    'transferencia', (select to_jsonb(t) - 'id' from clippr_datos_transferencia t),
    'avisos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'business_id', a.business_id, 'negocio', b.name,
                 'monto', a.monto, 'meses', a.meses, 'referencia', a.referencia, 'nota', a.nota, 'fecha', a.created_at)
                 order by a.created_at)
               from suscripcion_avisos_pago a join businesses b on b.id = a.business_id where a.estado = 'pendiente'), '[]'::jsonb));
end $$;

create or replace function public.admin_aviso_registrar_v1(p_aviso uuid, p_meses int, p_monto numeric, p_medio text default 'transferencia')
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare a suscripcion_avisos_pago; v_cobro uuid;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  select * into a from suscripcion_avisos_pago where id = p_aviso and estado = 'pendiente' for update;
  if a.id is null then raise exception 'aviso_inexistente'; end if;
  v_cobro := public.admin_registrar_cobro_v1(a.business_id, p_meses, p_monto, p_medio, a.referencia, 'Aviso de transferencia del negocio');
  update suscripcion_avisos_pago set estado = 'registrado', cobro_id = v_cobro, resuelto_por = auth.uid(), resuelto_at = now() where id = a.id;
  return v_cobro;
end $$;

create or replace function public.admin_aviso_descartar_v1(p_aviso uuid, p_motivo text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare a suscripcion_avisos_pago;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'motivo_obligatorio'; end if;
  update suscripcion_avisos_pago set estado = 'descartado', motivo = btrim(p_motivo), resuelto_por = auth.uid(), resuelto_at = now()
   where id = p_aviso and estado = 'pendiente' returning * into a;
  if a.id is null then raise exception 'aviso_inexistente'; end if;
  insert into suscripcion_historial (business_id, accion, detalle, motivo, admin_id)
  values (a.business_id, 'aviso_descartado', jsonb_build_object('aviso_id', a.id, 'monto', a.monto), btrim(p_motivo), auth.uid());
end $$;

create or replace function public.admin_datos_transferencia_v1(p_titular text, p_cuit text, p_banco text, p_cbu text, p_alias text, p_instrucciones text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  update clippr_datos_transferencia set
    titular = nullif(btrim(coalesce(p_titular, '')), ''), cuit = nullif(btrim(coalesce(p_cuit, '')), ''),
    banco = nullif(btrim(coalesce(p_banco, '')), ''), cbu = nullif(regexp_replace(coalesce(p_cbu, ''), '\s', '', 'g'), ''),
    alias = nullif(btrim(coalesce(p_alias, '')), ''), instrucciones = nullif(btrim(coalesce(p_instrucciones, '')), ''),
    updated_at = now(), updated_by = auth.uid();
  insert into suscripcion_historial (business_id, accion, admin_id) values (null, 'datos_transferencia', auth.uid());
end $$;

revoke all on function public.admin_avisos_pago_v1(), public.admin_aviso_registrar_v1(uuid, int, numeric, text),
  public.admin_aviso_descartar_v1(uuid, text), public.admin_datos_transferencia_v1(text, text, text, text, text, text) from public, anon;
grant execute on function public.admin_avisos_pago_v1(), public.admin_aviso_registrar_v1(uuid, int, numeric, text),
  public.admin_aviso_descartar_v1(uuid, text), public.admin_datos_transferencia_v1(text, text, text, text, text, text) to authenticated;

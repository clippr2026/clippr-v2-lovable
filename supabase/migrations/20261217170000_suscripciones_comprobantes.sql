-- Suscripciones: pago por transferencia con comprobante obligatorio y revisión de Clippr.
-- El dueño (o admin general) sube un único comprobante (imagen o PDF) por el total mensual de todas sus sucursales.
-- El envío NO renueva nada: queda «en revisión» hasta que Clippr lo aprueba (registra el cobro una sola vez) o lo
-- rechaza con motivo (el negocio puede subir otro). Un mismo comprobante no se acepta dos veces y hay a lo sumo una
-- solicitud en revisión por negocio. Archivos en un bucket privado: los ve el negocio dueño y Clippr. Vale para todo negocio.

-- ── Archivos ──
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes-suscripcion', 'comprobantes-suscripcion', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;

-- Carpeta = id del negocio; se valida el formato antes de convertir (las políticas se evalúan sobre todo storage.objects).
create or replace function public._propietario_carpeta_negocio(p_carpeta text)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if p_carpeta is null or p_carpeta !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return public._es_propietario_negocio(p_carpeta::uuid);
end $$;
revoke all on function public._propietario_carpeta_negocio(text) from public, anon;
grant execute on function public._propietario_carpeta_negocio(text) to authenticated;

create policy "comprobantes_suscripcion_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes-suscripcion'
              and public._propietario_carpeta_negocio((storage.foldername(name))[1]));
create policy "comprobantes_suscripcion_select" on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes-suscripcion'
         and (public.es_dueno_clippr() or public._propietario_carpeta_negocio((storage.foldername(name))[1])));


-- ── Solicitudes de pago ──
alter table public.suscripcion_avisos_pago
  add column comprobante_path text,
  add column comprobante_hash text,
  add column detalle jsonb,
  drop constraint suscripcion_avisos_pago_estado_check,
  add constraint suscripcion_avisos_pago_estado_check check (estado in ('pendiente', 'registrado', 'descartado', 'rechazado'));
create unique index suscripcion_avisos_hash_unico on public.suscripcion_avisos_pago (comprobante_hash)
  where comprobante_hash is not null and estado in ('pendiente', 'registrado');

-- Mi suscripción: datos para transferir, solicitud en revisión y último rechazo (si es posterior).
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
                from suscripcion_avisos_pago a where a.business_id = p_business and a.estado = 'pendiente'),
    'rechazo', (select jsonb_build_object('fecha', a.resuelto_at, 'motivo', a.motivo, 'monto', a.monto)
                  from suscripcion_avisos_pago a
                 where a.business_id = p_business and a.estado = 'rechazado'
                   and not exists (select 1 from suscripcion_avisos_pago o where o.business_id = p_business
                                     and o.estado in ('pendiente', 'registrado') and o.id <> a.id and o.created_at >= a.created_at)
                 order by a.resuelto_at desc limit 1));
end $$;

-- Enviar comprobante: el importe y el detalle por sucursal los calcula el servidor.
create or replace function public.suscripcion_enviar_comprobante_v1(p_business uuid, p_path text, p_hash text, p_referencia text default null)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid; v_sus jsonb;
begin
  if not public._es_propietario_negocio(p_business) then raise exception 'sin_permiso'; end if;
  if p_path is null or split_part(p_path, '/', 1) <> p_business::text
     or not exists (select 1 from storage.objects o where o.bucket_id = 'comprobantes-suscripcion' and o.name = p_path) then
    raise exception 'comprobante_obligatorio';
  end if;
  if nullif(btrim(coalesce(p_hash, '')), '') is null then raise exception 'comprobante_obligatorio'; end if;
  if exists (select 1 from suscripcion_avisos_pago where business_id = p_business and estado = 'pendiente') then
    raise exception 'aviso_pendiente';
  end if;
  if exists (select 1 from suscripcion_avisos_pago where comprobante_hash = p_hash and estado in ('pendiente', 'registrado')) then
    raise exception 'comprobante_repetido';
  end if;
  v_sus := public._suscripcion_estado(p_business);
  if coalesce((v_sus->>'monto_mensual')::numeric, 0) <= 0 then raise exception 'monto_invalido'; end if;
  insert into suscripcion_avisos_pago (business_id, monto, meses, referencia, comprobante_path, comprobante_hash, detalle, creado_por)
  values (p_business, (v_sus->>'monto_mensual')::numeric, 1, nullif(btrim(coalesce(p_referencia, '')), ''), p_path, p_hash,
          jsonb_build_object('sucursales', v_sus->'detalle', 'descuento', v_sus->'descuento', 'vence', v_sus->'vence'), auth.uid())
  returning id into v_id;
  insert into suscripcion_historial (business_id, accion, detalle, admin_id)
  values (p_business, 'aviso_pago', jsonb_build_object('aviso_id', v_id, 'monto', v_sus->'monto_mensual', 'comprobante', true), auth.uid());
  return v_id;
end $$;
revoke all on function public.suscripcion_enviar_comprobante_v1(uuid, text, text, text) from public, anon;
grant execute on function public.suscripcion_enviar_comprobante_v1(uuid, text, text, text) to authenticated;

-- El aviso sin comprobante deja de estar disponible.
revoke all on function public.suscripcion_avisar_pago_v1(uuid, numeric, int, text, text) from authenticated;

-- ── Panel Clippr ──
create or replace function public.admin_avisos_pago_v1()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  return jsonb_build_object(
    'transferencia', (select to_jsonb(t) - 'id' from clippr_datos_transferencia t),
    'avisos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'business_id', a.business_id, 'negocio', b.name,
                 'monto', a.monto, 'meses', a.meses, 'referencia', a.referencia, 'nota', a.nota, 'fecha', a.created_at,
                 'comprobante_path', a.comprobante_path, 'detalle', a.detalle)
                 order by a.created_at)
               from suscripcion_avisos_pago a join businesses b on b.id = a.business_id where a.estado = 'pendiente'), '[]'::jsonb));
end $$;

-- Rechazar (antes «descartar»): con motivo; el negocio lo ve y puede enviar otro comprobante.
create or replace function public.admin_aviso_descartar_v1(p_aviso uuid, p_motivo text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare a suscripcion_avisos_pago;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'motivo_obligatorio'; end if;
  update suscripcion_avisos_pago set estado = 'rechazado', motivo = btrim(p_motivo), resuelto_por = auth.uid(), resuelto_at = now()
   where id = p_aviso and estado = 'pendiente' returning * into a;
  if a.id is null then raise exception 'aviso_inexistente'; end if;
  insert into suscripcion_historial (business_id, accion, detalle, motivo, admin_id)
  values (a.business_id, 'aviso_rechazado', jsonb_build_object('aviso_id', a.id, 'monto', a.monto), btrim(p_motivo), auth.uid());
end $$;

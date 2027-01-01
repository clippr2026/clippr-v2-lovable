-- Fidelización: cancelar la tarjeta de un cliente (y reactivarla).
-- · Cancelada: no suma sellos, no manda correos, no se canjea y no se crea otra sola. Nada se borra.
-- · Al reactivarla recupera sellos y recompensas; las visitas hechas mientras estuvo cancelada no suman.
-- Vale para todos los negocios y sucursales. No toca cobros, comisiones ni stock.
alter table public.fidelizacion_tarjetas
  add column if not exists cancelada_at timestamptz,
  add column if not exists cancelada_por uuid,
  add column if not exists cancelada_por_nombre text,
  -- Períodos cancelados ya terminados (con reactivación).
  add column if not exists cancelaciones tstzmultirange not null default '{}';

CREATE OR REPLACE FUNCTION public._fid_reevaluar(p_tarjeta uuid, p_dia date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_t public.fidelizacion_tarjetas;
  v_g public.fidelizacion_programas;
  v_p public.payments;
  v_s public.fidelizacion_sellos;
  v_f public.fidelizacion_recompensas;
  v_nuevo boolean := false;
  v_motivo text := 'Venta anulada o modificada';
  v_res int;
  v_emp uuid; -- profesional de la tarjeta (modo «mismo profesional»)
begin
  select * into v_t from public.fidelizacion_tarjetas where id = p_tarjeta for update;
  if not found then return; end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_t.business_id and branch_id = v_t.branch_id;
  if v_g.business_id is null then return; end if;
  -- «Mismo profesional»: solo suman los cobros del profesional de la primera visita de la tarjeta.
  if v_g.profesional_tarjeta = 'mismo' then
    v_emp := public._fid_profesional_tarjeta(v_t.id, p_dia);
  end if;

  -- Solo cuentan los cobros de la sucursal de la tarjeta.
  select p.* into v_p from public.payments p
   where p.business_id = v_t.business_id and p.client_id = v_t.client_id
     and public._sucursal_del_negocio(p.business_id, p.branch_id) = v_t.branch_id
     and public._fid_dia(p) = p_dia
     and public._fid_momento(p) >= v_t.activada_at
     and public._fid_pago_valido(p, v_g)
     and (v_emp is null or public._fid_profesional_pago(p) = v_emp)
   order by public._fid_momento(p), p.id
   limit 1;
  select * into v_s from public.fidelizacion_sellos where tarjeta_id = v_t.id and dia = p_dia for update;

  -- La visita en la que se canjea la recompensa final no suma sello en la tarjeta nueva.
  if v_p.id is not null and (v_s.id is null or v_s.ciclo is null) and exists (
       select 1 from public.fidelizacion_recompensas r
        where r.tarjeta_id = v_t.id and r.final and r.estado = 'canjeada' and r.canjeada_dia = p_dia) then
    v_p := null;
    v_motivo := 'Visita de la recompensa final';
  end if;

  if v_p.id is not null then
    if v_s.id is null then
      if not v_g.activo or v_t.cancelada_at is not null then return; end if; -- pausado o tarjeta cancelada: no suma sellos nuevos
      if public._fid_momento(v_p) <@ v_t.cancelaciones then return; end if; -- visita hecha mientras estuvo cancelada
      insert into public.fidelizacion_sellos (tarjeta_id, business_id, dia, payment_id, appointment_id, employee_id)
      values (v_t.id, v_t.business_id, p_dia, v_p.id, v_p.appointment_id, public._fid_profesional_pago(v_p));
      v_nuevo := true;
    elsif v_s.anulado_at is not null then
      -- La venta se restableció: el sello vuelve a la tarjeta actual.
      update public.fidelizacion_sellos
         set anulado_at = null, anulado_motivo = null, ciclo = null,
             payment_id = v_p.id, appointment_id = v_p.appointment_id, employee_id = public._fid_profesional_pago(v_p)
       where id = v_s.id;
    elsif v_s.payment_id is distinct from v_p.id then
      update public.fidelizacion_sellos
         set payment_id = v_p.id, appointment_id = v_p.appointment_id, employee_id = public._fid_profesional_pago(v_p)
       where id = v_s.id;
    end if;
  elsif v_s.id is not null and v_s.anulado_at is null then
    update public.fidelizacion_sellos set anulado_at = now(), anulado_motivo = v_motivo where id = v_s.id;
    if v_s.ciclo is not null then
      -- El sello era de un ciclo ya cerrado: si su recompensa final no se canjeó, se revoca y ese
      -- ciclo se reabre (con los sellos posteriores); si ya se canjeó, queda como está.
      select * into v_f from public.fidelizacion_recompensas
       where tarjeta_id = v_t.id and ciclo = v_s.ciclo and final and estado <> 'revocada' limit 1;
      if v_f.id is not null and v_f.estado = 'disponible' then
        update public.fidelizacion_recompensas set estado = 'revocada', revocada_at = now() where id = v_f.id;
        update public.fidelizacion_recompensas set estado = 'revocada', revocada_at = now()
         where tarjeta_id = v_t.id and ciclo > v_s.ciclo and estado = 'disponible';
        update public.fidelizacion_sellos set ciclo = null where tarjeta_id = v_t.id and ciclo >= v_s.ciclo;
        update public.fidelizacion_tarjetas 
           set ciclo = v_s.ciclo, condiciones = condiciones || jsonb_build_object('ciclo', v_s.ciclo) where id = v_t.id;
      end if;
    end if;
  end if;

  v_res := public._fid_formar_recompensas(v_t.id);
  if v_nuevo then
    perform public._fid_encolar(v_t.id, case
      when v_res > 0 then 'recompensa'
      when (select count(*) from public.fidelizacion_sellos where tarjeta_id = v_t.id) = 1 then 'activada'
      else 'sello' end);
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public._fid_encolar(p_tarjeta uuid, p_tipo text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_t public.fidelizacion_tarjetas;
  v_g public.fidelizacion_programas;
  v_c public.clients;
  prioridad constant text[] := array['tarjeta', 'sello', 'activada', 'recompensa'];
begin
  select * into v_t from public.fidelizacion_tarjetas where id = p_tarjeta;
  if not found or v_t.cancelada_at is not null then return false; end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_t.business_id and branch_id = v_t.branch_id;
  select * into v_c from public.clients where id = v_t.client_id;
  if not public._fid_email_valido(v_c.email) or not coalesce(v_c.fidelizacion_correos, true) then return false; end if;
  if p_tipo = 'sello' and v_g.correo = 'hitos' then return false; end if;
  -- «No enviar»: solo sale la tarjeta que el equipo manda a mano desde la ficha.
  if p_tipo <> 'tarjeta' and v_g.correo = 'nunca' then return false; end if;
  insert into public.fidelizacion_correos (tarjeta_id, business_id, tipo) values (v_t.id, v_t.business_id, p_tipo)
  on conflict (tarjeta_id) where enviado_at is null do update
    set tipo = case when array_position(prioridad, excluded.tipo) > array_position(prioridad, public.fidelizacion_correos.tipo)
                    then excluded.tipo else public.fidelizacion_correos.tipo end;
  return true;
end $function$;

CREATE OR REPLACE FUNCTION public._fid_estado(p_tarjeta uuid, p_historial boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'id', t.id,
    'token', t.token,
    'activada_at', t.activada_at,
    'origen', t.origen,
    'ciclo', t.ciclo,
    'visitas', public._fid_condiciones(t.id) -> 'visitas',
    'recompensas', public._fid_condiciones(t.id) -> 'recompensas',
    'sucursal_id', t.branch_id,
    'cancelada_at', t.cancelada_at,
    'cancelada_por', t.cancelada_por_nombre,
    -- Cancelada: lo que quedó sin usar no se ofrece en Caja, pero se recupera al reactivarla.
    'guardadas', (select count(*) from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'disponible' and t.cancelada_at is not null),
    -- Con «mismo profesional», quién atiende esta tarjeta (el de su primera visita).
    'profesional', (select e.full_name from public.fidelizacion_programas g, public.employees e
                     where g.business_id = t.business_id and g.branch_id = t.branch_id and g.profesional_tarjeta = 'mismo'
                       and e.id = public._fid_profesional_tarjeta(t.id, null)),
    'sellos', (select count(*) from public.fidelizacion_sellos s where s.tarjeta_id = t.id and s.anulado_at is null and s.ciclo is null),
    'disponibles', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'descripcion', r.descripcion, 'ganada_at', r.ganada_at,
                                   'tipo', r.tipo, 'valor', r.valor, 'posicion', r.posicion, 'final', r.final, 'ciclo', r.ciclo, 'servicio_id', r.servicio_id) order by r.ganada_at, r.posicion)
                     from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'disponible' and t.cancelada_at is null), '[]'::jsonb),
    -- Visitas de la tarjeta actual cuya recompensa ya se usó (para marcarlas en la tarjeta).
    'usadas', coalesce((select jsonb_agg(r.posicion) from public.fidelizacion_recompensas r
                         where r.tarjeta_id = t.id and r.ciclo = t.ciclo and r.estado = 'canjeada'), '[]'::jsonb),
    'canjeadas', (select count(*) from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'canjeada'),
    'total_sellos', (select count(*) from public.fidelizacion_sellos s where s.tarjeta_id = t.id and s.anulado_at is null),
    'historial', case when p_historial then coalesce((
      select jsonb_agg(h order by h ->> 'fecha' desc) from (
        select jsonb_build_object('tipo', case when s.anulado_at is null then 'sello' else 'sello_anulado' end,
                                  'fecha', coalesce(s.anulado_at, s.creado_at), 'dia', s.dia,
                                  'detalle', case when s.anulado_at is null then coalesce(e.full_name, '') else s.anulado_motivo end) h
          from public.fidelizacion_sellos s left join public.employees e on e.id = s.employee_id
         where s.tarjeta_id = t.id
        union all
        select jsonb_build_object('tipo', 'recompensa', 'fecha', r.ganada_at, 'detalle', r.descripcion)
          from public.fidelizacion_recompensas r where r.tarjeta_id = t.id
        union all
        select jsonb_build_object('tipo', 'canje', 'fecha', r.canjeada_at, 'detalle', r.descripcion || coalesce(' · ' || r.canjeada_por_nombre, ''))
          from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'canjeada'
        union all
        select jsonb_build_object('tipo', 'recompensa_revocada', 'fecha', r.revocada_at, 'detalle', r.descripcion)
          from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'revocada'
        union all
        select jsonb_build_object('tipo', 'activada', 'fecha', t.activada_at, 'detalle', t.origen)
        union all
        select jsonb_build_object('tipo', 'cancelada', 'fecha', t.cancelada_at, 'detalle', coalesce(t.cancelada_por_nombre, '')) where t.cancelada_at is not null
        union all
        select jsonb_build_object('tipo', 'cancelada', 'fecha', lower(x), 'detalle', '') from unnest(t.cancelaciones) x
        union all
        select jsonb_build_object('tipo', 'reactivada', 'fecha', upper(x), 'detalle', '') from unnest(t.cancelaciones) x
      ) x), '[]'::jsonb) else null end)
  from public.fidelizacion_tarjetas t where t.id = p_tarjeta
$function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_cliente(p_client uuid, p_branch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_c public.clients;
  v_g public.fidelizacion_programas;
  v_rama uuid;
  v_t uuid;
begin
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null or not public.user_is_business_member(v_c.business_id) then raise exception 'sin_acceso'; end if;
  v_rama := public._sucursal_del_negocio(v_c.business_id, p_branch);
  select * into v_g from public.fidelizacion_programas where business_id = v_c.business_id and branch_id = v_rama;
  select id into v_t from public.fidelizacion_tarjetas where client_id = p_client and business_id = v_c.business_id and branch_id = v_rama;
  return jsonb_build_object(
    -- Con tarjeta empezada, sus propias visitas y recompensas.
    'programa', case when v_t is null then public._fid_programa_json(v_g) else public._fid_programa_json(v_g) || public._fid_condiciones(v_t) end,
    'tarjeta', case when v_t is null then null else public._fid_estado(v_t, true) end,
    'puede_cancelar', public._fid_admin(v_c.business_id),
    'generico', v_c.es_generico,
    'email', case when public._fid_email_valido(v_c.email) and public._clientes_acceso(v_c.business_id) <> 'propios'
      and public._cliente_visible(v_c.business_id, v_c.id, v_c.branch_id, v_c.es_generico) then btrim(v_c.email) end,
    'acepta_correos', v_c.fidelizacion_correos,
    'slug', public._fid_slug_de(v_c.business_id, v_rama),
    'negocio', public._fid_negocio_json(v_c.business_id, v_rama));
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_tarjeta(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_t public.fidelizacion_tarjetas;
  v_g public.fidelizacion_programas;
  v_c public.clients;
  v_e jsonb;
begin
  select * into v_t from public.fidelizacion_tarjetas where token = p_token;
  if v_t.id is null then return null; end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_t.business_id and branch_id = v_t.branch_id;
  select * into v_c from public.clients where id = v_t.client_id;
  v_e := public._fid_estado(v_t.id, true);
  return jsonb_build_object('negocio', public._fid_negocio_json(v_t.business_id, v_t.branch_id),
    'programa', jsonb_build_object('activo', v_g.activo, 'visitas', v_e -> 'visitas', 'recompensa', v_g.recompensa, 'recompensas', v_e -> 'recompensas', 'diseno', v_g.diseno),
    'cliente', split_part(btrim(v_c.full_name), ' ', 1),
    'sellos', v_e -> 'sellos', 'disponibles', v_e -> 'disponibles', 'canjeadas', v_e -> 'canjeadas', 'usadas', v_e -> 'usadas', 'profesional', v_e -> 'profesional',
    'activada_at', v_t.activada_at, 'cancelada', v_t.cancelada_at is not null,
    -- Historial sin nombres del equipo.
    'historial', coalesce((select jsonb_agg(h - 'detalle' || case when h ->> 'tipo' in ('recompensa', 'canje') then jsonb_build_object('detalle', split_part(h ->> 'detalle', ' · ', 1)) else '{}'::jsonb end)
                             from jsonb_array_elements(v_e -> 'historial') h where h ->> 'tipo' <> 'activada'), '[]'::jsonb),
    'tiene_correo', public._fid_email_valido(v_c.email),
    'acepta_correos', v_c.fidelizacion_correos);
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_panel(p_business uuid, p_buscar text, p_branch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_g public.fidelizacion_programas;
  v_rama uuid := public._sucursal_del_negocio(p_business, p_branch);
  v_q text := nullif(lower(btrim(coalesce(p_buscar, ''))), '');
begin
  if not public._fid_admin(p_business) then raise exception 'sin_acceso'; end if;
  select * into v_g from public.fidelizacion_programas where business_id = p_business and branch_id = v_rama;
  return jsonb_build_object(
    'participantes', (select count(*) from public.fidelizacion_tarjetas where business_id = p_business and branch_id = v_rama and cancelada_at is null),
    'sellos', (select count(*) from public.fidelizacion_sellos s join public.fidelizacion_tarjetas t on t.id = s.tarjeta_id
                where t.business_id = p_business and t.branch_id = v_rama and s.anulado_at is null),
    'disponibles', (select count(*) from public.fidelizacion_recompensas r join public.fidelizacion_tarjetas t on t.id = r.tarjeta_id
                     where t.business_id = p_business and t.branch_id = v_rama and r.estado = 'disponible' and t.cancelada_at is null),
    'canjeadas', (select count(*) from public.fidelizacion_recompensas r join public.fidelizacion_tarjetas t on t.id = r.tarjeta_id
                   where t.business_id = p_business and t.branch_id = v_rama and r.estado = 'canjeada'),
    'clientes', coalesce((
      select jsonb_agg(x order by (x ->> 'disponibles')::int desc, (x ->> 'sellos')::int desc, x ->> 'nombre')
        from (
          select jsonb_build_object('client_id', c.id, 'nombre', c.full_name, 'telefono', c.phone,
                   'sellos', (select count(*) from public.fidelizacion_sellos s where s.tarjeta_id = t.id and s.anulado_at is null and s.ciclo is null),
                   'disponibles', (select count(*) from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'disponible'),
                   'visitas', public._fid_condiciones(t.id) -> 'visitas',
                   'activada_at', t.activada_at) x
            from public.fidelizacion_tarjetas t join public.clients c on c.id = t.client_id
           where t.business_id = p_business and t.branch_id = v_rama and t.cancelada_at is null
             and (v_q is null or lower(c.full_name) like '%' || v_q || '%' or coalesce(c.phone, '') like '%' || v_q || '%'
                  or lower(coalesce(c.email, '')) like '%' || v_q || '%')
           limit 300) y), '[]'::jsonb),
    'visitas', v_g.visitas);
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_canjear(p_recompensa uuid, p_payment uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_r public.fidelizacion_recompensas;
  v_t public.fidelizacion_tarjetas;
  v_p public.payments;
  v_nombre text;
  v_dia date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  select * into v_r from public.fidelizacion_recompensas where id = p_recompensa for update;
  if v_r.id is null or not public.user_is_business_member(v_r.business_id) then raise exception 'sin_acceso'; end if;
  if v_r.estado <> 'disponible' then raise exception 'recompensa_no_disponible'; end if;
  select * into v_t from public.fidelizacion_tarjetas where id = v_r.tarjeta_id;
  if v_t.cancelada_at is not null then raise exception 'tarjeta_cancelada'; end if;
  if p_payment is not null then
    select * into v_p from public.payments where id = p_payment and business_id = v_r.business_id and client_id = v_t.client_id;
    if v_p.id is null then raise exception 'sin_acceso'; end if;
    v_dia := public._fid_dia(v_p);
  end if;
  select coalesce(nullif(btrim(tm.full_name), ''), nullif(btrim(p.full_name), '')) into v_nombre
    from (select auth.uid() uid) u
    left join public.team_members tm on tm.auth_user_id = u.uid and tm.business_id = v_r.business_id
    left join public.profiles p on p.id = u.uid
   limit 1;
  update public.fidelizacion_recompensas
     set estado = 'canjeada', canjeada_at = now(), canjeada_por = auth.uid(), canjeada_por_nombre = v_nombre,
         canjeada_dia = v_dia, payment_id = p_payment
   where id = v_r.id;
  -- Final: esa visita no suma sello en la tarjeta nueva. Intermedia: su visita cuenta aunque sea gratis.
  perform public._fid_reevaluar(v_t.id, v_dia);
  return public.fidelizacion_cliente(v_t.client_id, v_t.branch_id);
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_enviar(p_client uuid, p_branch uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_c public.clients;
  v_t uuid;
begin
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null or not public.user_is_business_member(v_c.business_id) then raise exception 'sin_acceso'; end if;
  select id into v_t from public.fidelizacion_tarjetas
   where client_id = p_client and business_id = v_c.business_id
     and branch_id = public._sucursal_del_negocio(v_c.business_id, p_branch);
  if v_t is null then raise exception 'sin_tarjeta'; end if;
  if exists (select 1 from public.fidelizacion_tarjetas where id = v_t and cancelada_at is not null) then raise exception 'tarjeta_cancelada'; end if;
  if not public._fid_email_valido(v_c.email) then raise exception 'sin_correo'; end if;
  -- Pedido explícito del negocio: vuelve a habilitar los correos de la tarjeta.
  update public.clients set fidelizacion_correos = true where id = p_client and not fidelizacion_correos;
  return public._fid_encolar(v_t, 'tarjeta');
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_correos_pendientes(p_limit integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v jsonb;
begin
  with elegidos as (
    select q.id from public.fidelizacion_correos q
     where q.enviado_at is null and q.intentos < 5
       and (q.reclamado_at is null or q.reclamado_at < now() - interval '10 minutes')
     order by q.creado_at
     limit greatest(1, least(coalesce(p_limit, 20), 50))
     for update skip locked
  ), reclamados as (
    update public.fidelizacion_correos q set reclamado_at = now(), intentos = q.intentos + 1
      from elegidos e where q.id = e.id
    returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'tipo', r.tipo, 'email', btrim(c.email), 'cliente', split_part(btrim(c.full_name), ' ', 1),
    'token', t.token, 'negocio', public._fid_negocio_json(t.business_id, t.branch_id),
    'business_email', coalesce(case when t.branch_id is distinct from public._sucursal_principal(t.business_id)
                                  then nullif(trim(coalesce(public._config_de_sucursal(t.business_id, t.branch_id) -> '_branding' ->> 'email', '')), '') end, b.email),
    'programa', jsonb_build_object('recompensa', g.recompensa, 'diseno', g.diseno) || public._fid_condiciones(t.id),
    'estado', public._fid_estado(t.id, false) - 'historial',
    'valido', public._fid_email_valido(c.email) and c.fidelizacion_correos and g.activo and t.cancelada_at is null and (g.correo <> 'nunca' or r.tipo = 'tarjeta'))), '[]'::jsonb)
    into v
    from reclamados r
    join public.fidelizacion_tarjetas t on t.id = r.tarjeta_id
    join public.clients c on c.id = t.client_id
    join public.businesses b on b.id = t.business_id
    join public.fidelizacion_programas g on g.business_id = t.business_id and g.branch_id = t.branch_id;
  return v;
end $function$;

create or replace function public.fidelizacion_cancelar(p_client uuid, p_branch uuid, p_cancelar boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_c public.clients;
  v_rama uuid;
  v_t public.fidelizacion_tarjetas;
  v_nombre text;
begin
  select * into v_c from public.clients where id = p_client;
  -- Mismo permiso que configurar el programa: dueño, socios y administradores generales.
  if v_c.id is null or not public._fid_admin(v_c.business_id) then raise exception 'sin_acceso'; end if;
  v_rama := public._sucursal_del_negocio(v_c.business_id, p_branch);
  select * into v_t from public.fidelizacion_tarjetas
   where client_id = p_client and business_id = v_c.business_id and branch_id = v_rama for update;
  if v_t.id is null then raise exception 'sin_tarjeta'; end if;
  if p_cancelar and v_t.cancelada_at is null then
    select coalesce(nullif(btrim(tm.full_name), ''), nullif(btrim(p.full_name), '')) into v_nombre
      from (select auth.uid() uid) u
      left join public.team_members tm on tm.auth_user_id = u.uid and tm.business_id = v_c.business_id
      left join public.profiles p on p.id = u.uid
     limit 1;
    update public.fidelizacion_tarjetas set cancelada_at = now(), cancelada_por = auth.uid(), cancelada_por_nombre = v_nombre where id = v_t.id;
  elsif not p_cancelar and v_t.cancelada_at is not null then
    update public.fidelizacion_tarjetas
       set cancelaciones = cancelaciones + tstzmultirange(tstzrange(v_t.cancelada_at, now(), '[)')),
           cancelada_at = null, cancelada_por = null, cancelada_por_nombre = null
     where id = v_t.id;
  end if;
  return public.fidelizacion_cliente(p_client, v_rama);
end $function$;

revoke all on function public.fidelizacion_cancelar(uuid, uuid, boolean) from public, anon;
grant execute on function public.fidelizacion_cancelar(uuid, uuid, boolean) to authenticated;

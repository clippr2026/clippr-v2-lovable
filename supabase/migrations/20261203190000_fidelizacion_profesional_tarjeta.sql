-- Fidelización: la tarjeta suma con cualquier profesional (como hasta ahora) o solo con el profesional
-- de su primera visita. Las tarjetas, sellos y recompensas ya existentes no se modifican.
alter table public.fidelizacion_programas
  add column if not exists profesional_tarjeta text not null default 'cualquiera'
  check (profesional_tarjeta in ('cualquiera', 'mismo'));

-- Profesional de un cobro: el del cobro o, si no lo tiene, el del turno.
create or replace function public._fid_profesional_pago(p public.payments)
returns uuid language sql stable security definer set search_path = public
as $$ select coalesce(p.employee_id, (select a.employee_id from public.appointments a where a.id = p.appointment_id)) $$;

-- Profesional de la tarjeta: el de su primera visita con sello vigente (antes del día dado, si se pasa).
create or replace function public._fid_profesional_tarjeta(p_tarjeta uuid, p_antes date)
returns uuid language sql stable security definer set search_path = public
as $$
  select s.employee_id from public.fidelizacion_sellos s
   where s.tarjeta_id = p_tarjeta and s.anulado_at is null and s.employee_id is not null
     and (p_antes is null or s.dia < p_antes)
   order by s.dia limit 1
$$;
revoke all on function public._fid_profesional_pago(public.payments) from public, anon, authenticated;
revoke all on function public._fid_profesional_tarjeta(uuid, date) from public, anon, authenticated;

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
  select * into v_g from public.fidelizacion_programas where business_id = v_t.business_id;
  if v_g.business_id is null then return; end if;
  -- «Mismo profesional»: solo suman los cobros del profesional de la primera visita de la tarjeta.
  if v_g.profesional_tarjeta = 'mismo' then
    v_emp := public._fid_profesional_tarjeta(v_t.id, p_dia);
  end if;

  select p.* into v_p from public.payments p
   where p.business_id = v_t.business_id and p.client_id = v_t.client_id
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
      if not v_g.activo then return; end if; -- programa pausado: no suma sellos nuevos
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
        update public.fidelizacion_tarjetas set ciclo = v_s.ciclo where id = v_t.id;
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
end $function$

;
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
    -- Con «mismo profesional», quién atiende esta tarjeta (el de su primera visita).
    'profesional', (select e.full_name from public.fidelizacion_programas g, public.employees e
                     where g.business_id = t.business_id and g.profesional_tarjeta = 'mismo'
                       and e.id = public._fid_profesional_tarjeta(t.id, null)),
    'sellos', (select count(*) from public.fidelizacion_sellos s where s.tarjeta_id = t.id and s.anulado_at is null and s.ciclo is null),
    'disponibles', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'descripcion', r.descripcion, 'ganada_at', r.ganada_at,
                                   'tipo', r.tipo, 'valor', r.valor, 'posicion', r.posicion, 'final', r.final, 'ciclo', r.ciclo) order by r.ganada_at, r.posicion)
                     from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'disponible'), '[]'::jsonb),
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
      ) x), '[]'::jsonb) else null end)
  from public.fidelizacion_tarjetas t where t.id = p_tarjeta
$function$

;
CREATE OR REPLACE FUNCTION public._fid_programa_json(g fidelizacion_programas)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
  select case when g.business_id is null then null else jsonb_build_object(
    'activo', g.activo, 'visitas', g.visitas, 'recompensas', g.recompensas, 'recompensa', g.recompensa,
    'servicios', to_jsonb(g.servicios), 'profesional_tarjeta', g.profesional_tarjeta, 'modalidad', g.modalidad, 'correo', g.correo, 'diseno', g.diseno,
    'activado_at', g.activado_at) end
$function$

;
CREATE OR REPLACE FUNCTION public.fidelizacion_programa_guardar(p_business uuid, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_g public.fidelizacion_programas;
  v_activo boolean := coalesce((p_datos ->> 'activo')::boolean, false);
  v_visitas int := (p_datos ->> 'visitas')::int;
  v_recompensas jsonb;
  v_diseno jsonb := coalesce(p_datos -> 'diseno', '{}'::jsonb);
  r record;
begin
  if not public._fid_admin(p_business) then raise exception 'sin_acceso'; end if;
  if v_visitas is null or v_visitas not between 2 and 30 then raise exception 'recompensas_invalidas'; end if;
  v_recompensas := public._fid_normalizar_recompensas(p_datos -> 'recompensas', v_visitas);
  if jsonb_typeof(v_diseno) <> 'object' then v_diseno := '{}'::jsonb; end if;
  v_diseno := jsonb_strip_nulls(jsonb_build_object(
    'color', case when (v_diseno ->> 'color') ~ '^#[0-9a-fA-F]{6}$' then v_diseno ->> 'color' end,
    'fondo', case when v_diseno ->> 'fondo' in ('oscuro', 'claro') then v_diseno ->> 'fondo' end,
    'logo', case when jsonb_typeof(v_diseno -> 'logo') = 'boolean' then v_diseno -> 'logo' end,
    'nombre', nullif(left(btrim(coalesce(v_diseno ->> 'nombre', '')), 40), ''),
    'lema', nullif(left(btrim(coalesce(v_diseno ->> 'lema', '')), 60), '')));
  insert into public.fidelizacion_programas as g (business_id, activo, visitas, recompensas, recompensa, servicios, profesional_tarjeta, modalidad, correo, diseno, activado_at, actualizado_at)
  values (p_business, v_activo, v_visitas, v_recompensas,
          (select x ->> 'descripcion' from jsonb_array_elements(v_recompensas) x where (x ->> 'visita')::int = v_visitas),
          coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_datos -> 'servicios', '[]'::jsonb)) x), '{}'),
          case when p_datos ->> 'profesional_tarjeta' = 'mismo' then 'mismo' else 'cualquiera' end,
          coalesce(p_datos ->> 'modalidad', 'nuevos'),
          coalesce(p_datos ->> 'correo', 'cada_sello'),
          v_diseno,
          case when v_activo then now() end,
          now())
  on conflict (business_id) do update set
    activo = excluded.activo, visitas = excluded.visitas, recompensas = excluded.recompensas,
    recompensa = excluded.recompensa, servicios = excluded.servicios,
    -- Si el pedido no trae la opción (pantallas viejas), se conserva la que había.
    profesional_tarjeta = case when p_datos ? 'profesional_tarjeta' then excluded.profesional_tarjeta else g.profesional_tarjeta end,
    modalidad = excluded.modalidad,
    correo = excluded.correo, diseno = excluded.diseno,
    activado_at = coalesce(g.activado_at, excluded.activado_at), actualizado_at = now()
  returning * into v_g;
  -- Con la configuración nueva, las tarjetas que ya llegan a una recompensa la habilitan.
  for r in select id from public.fidelizacion_tarjetas where business_id = p_business loop
    if public._fid_formar_recompensas(r.id) > 0 then perform public._fid_encolar(r.id, 'recompensa'); end if;
  end loop;
  return public._fid_programa_json(v_g);
end $function$

;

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
  select * into v_g from public.fidelizacion_programas where business_id = v_t.business_id;
  select * into v_c from public.clients where id = v_t.client_id;
  v_e := public._fid_estado(v_t.id, true);
  return jsonb_build_object('negocio', public._fid_negocio_json(v_t.business_id),
    'programa', jsonb_build_object('activo', v_g.activo, 'visitas', v_g.visitas, 'recompensa', v_g.recompensa, 'recompensas', v_g.recompensas, 'diseno', v_g.diseno),
    'cliente', split_part(btrim(v_c.full_name), ' ', 1),
    'sellos', v_e -> 'sellos', 'disponibles', v_e -> 'disponibles', 'canjeadas', v_e -> 'canjeadas', 'usadas', v_e -> 'usadas', 'profesional', v_e -> 'profesional',
    'activada_at', v_t.activada_at,
    -- Historial sin nombres del equipo.
    'historial', coalesce((select jsonb_agg(h - 'detalle' || case when h ->> 'tipo' in ('recompensa', 'canje') then jsonb_build_object('detalle', split_part(h ->> 'detalle', ' · ', 1)) else '{}'::jsonb end)
                             from jsonb_array_elements(v_e -> 'historial') h where h ->> 'tipo' <> 'activada'), '[]'::jsonb),
    'tiene_correo', public._fid_email_valido(v_c.email),
    'acepta_correos', v_c.fidelizacion_correos);
end $function$

;

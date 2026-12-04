-- Fidelización por sucursal.
-- · Cada sucursal tiene su propio programa (fidelizacion_programas) y sus propias tarjetas (fidelizacion_tarjetas).
--   Sellos, recompensas y correos cuelgan de la tarjeta, así que quedan en la sucursal de la tarjeta.
-- · Un cobro suma sello en la tarjeta de la sucursal donde se cobró (payments.branch_id).
-- · Lo que existe hoy (programa, tarjetas, códigos) pasa a la sucursal principal.
-- · Página pública de una sucursal secundaria: /fidelizacion/<negocio>~<sucursal>. La principal sigue igual.
-- · Las funciones que la app llama sin sucursal siguen existiendo y usan la principal.

-- ── Estructura ──────────────────────────────────────────────────────────────────────────────────────────
alter table public.fidelizacion_programas add column if not exists branch_id uuid references public.branches(id) on delete cascade;
alter table public.fidelizacion_tarjetas add column if not exists branch_id uuid references public.branches(id) on delete restrict;
alter table public.fidelizacion_codigos add column if not exists branch_id uuid references public.branches(id) on delete cascade;

update public.fidelizacion_programas g set branch_id = public._sucursal_principal(g.business_id) where g.branch_id is null;
update public.fidelizacion_tarjetas t set branch_id = public._sucursal_principal(t.business_id) where t.branch_id is null;
update public.fidelizacion_codigos k set branch_id = public._sucursal_principal(k.business_id) where k.branch_id is null;

alter table public.fidelizacion_programas alter column branch_id set not null;
alter table public.fidelizacion_tarjetas alter column branch_id set not null;

alter table public.fidelizacion_programas drop constraint fidelizacion_programas_pkey;
alter table public.fidelizacion_programas add constraint fidelizacion_programas_pkey primary key (business_id, branch_id);
alter table public.fidelizacion_tarjetas drop constraint fidelizacion_tarjetas_business_id_client_id_key;
alter table public.fidelizacion_tarjetas add constraint fidelizacion_tarjetas_business_branch_client_key unique (business_id, branch_id, client_id);

-- ── Auxiliares ──────────────────────────────────────────────────────────────────────────────────────────
-- «negocio» o «negocio~sucursal» → negocio y sucursal (sin sufijo: la principal; sufijo inexistente: null).
CREATE OR REPLACE FUNCTION public._fid_slug(p_slug text, OUT business_id uuid, OUT branch_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select b.id,
         case when coalesce(split_part(p_slug, '~', 2), '') = '' then public._sucursal_principal(b.id)
              else (select br.id from public.branches br where br.business_id = b.id and br.slug = split_part(p_slug, '~', 2)) end
    from public.businesses b
   where b.slug = split_part(coalesce(p_slug, ''), '~', 1)
$function$;

-- Enlace público del programa de una sucursal.
CREATE OR REPLACE FUNCTION public._fid_slug_de(p_business uuid, p_branch uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select b.slug || coalesce((select '~' || br.slug from public.branches br
                              where br.id = p_branch and br.business_id = b.id and not br.is_principal and br.slug is not null), '')
    from public.businesses b where b.id = p_business
$function$;

-- Nombre, logo y diseño que se ven en la tarjeta. En una secundaria, los suyos (si no tiene, los del negocio)
-- y siempre el nombre de la sucursal cuando el negocio tiene más de una.
CREATE OR REPLACE FUNCTION public._fid_negocio_json(p_business uuid, p_branch uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with x as (
    select b.name, b.avatar_url, b.logo_url,
           coalesce((s.schedule -> '_branding')::jsonb, '{}'::jsonb) as marca_negocio,
           br.id as rama, br.name as rama_nombre, coalesce(br.is_principal, true) as principal,
           coalesce((bs.schedule -> '_branding')::jsonb, '{}'::jsonb) as marca_rama,
           (select count(*) from public.branches z where z.business_id = b.id and coalesce(z.is_active, true)) as ramas
      from public.businesses b
      left join public.business_settings s on s.business_id = b.id
      left join public.branches br on br.id = public._sucursal_del_negocio(b.id, p_branch)
      left join public.branch_settings bs on bs.business_id = b.id and bs.branch_id = br.id
     where b.id = p_business)
  select jsonb_build_object(
           'nombre', case when principal then name else coalesce(nullif(btrim(marca_rama ->> 'name'), ''), name) end,
           'slug', public._fid_slug_de(p_business, rama),
           'logo', case when principal then coalesce(avatar_url, logo_url)
                        else coalesce(nullif(marca_rama ->> 'avatar_url', ''), avatar_url, logo_url) end,
           'branding', case when principal then marca_negocio else marca_rama end,
           'sucursal', case when ramas > 1 then rama_nombre end)
    from x
$function$;

-- La versión sin sucursal: la principal.
CREATE OR REPLACE FUNCTION public._fid_negocio_json(p_business uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public._fid_negocio_json(p_business, null::uuid) $function$;

-- ── Motor de sellos ─────────────────────────────────────────────────────────────────────────────────────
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
  if not found then return false; end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_t.business_id and branch_id = v_t.branch_id;
  select * into v_c from public.clients where id = v_t.client_id;
  if not public._fid_email_valido(v_c.email) or not coalesce(v_c.fidelizacion_correos, true) then return false; end if;
  if p_tipo = 'sello' and v_g.correo = 'hitos' then return false; end if;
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
    'sucursal_id', t.branch_id,
    -- Con «mismo profesional», quién atiende esta tarjeta (el de su primera visita).
    'profesional', (select e.full_name from public.fidelizacion_programas g, public.employees e
                     where g.business_id = t.business_id and g.branch_id = t.branch_id and g.profesional_tarjeta = 'mismo'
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
$function$;

CREATE OR REPLACE FUNCTION public._fid_formar_recompensas(p_tarjeta uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_t public.fidelizacion_tarjetas;
  v_g public.fidelizacion_programas;
  v_n int;
  v_ids uuid[];
  r jsonb;
  k int;
  res int := 0;
begin
  select g.* into v_g from public.fidelizacion_programas g join public.fidelizacion_tarjetas t
      on t.business_id = g.business_id and t.branch_id = g.branch_id
   where t.id = p_tarjeta;
  if v_g.business_id is null then return 0; end if;
  loop
    select * into v_t from public.fidelizacion_tarjetas where id = p_tarjeta;
    select count(*) into v_n from public.fidelizacion_sellos where tarjeta_id = p_tarjeta and anulado_at is null and ciclo is null;
    -- Intermedias: la de la visita k se habilita con k-1 sellos; si se pierden sellos, la disponible se revoca.
    for r in select x from jsonb_array_elements(v_g.recompensas) x where (x ->> 'visita')::int < v_g.visitas loop
      k := (r ->> 'visita')::int;
      if v_n >= k - 1 then
        if not exists (select 1 from public.fidelizacion_recompensas where tarjeta_id = p_tarjeta and ciclo = v_t.ciclo and posicion = k and estado <> 'revocada') then
          insert into public.fidelizacion_recompensas (tarjeta_id, business_id, ciclo, posicion, final, tipo, valor, descripcion, visitas)
          values (p_tarjeta, v_t.business_id, v_t.ciclo, k, false, r ->> 'tipo', nullif(r ->> 'valor', '')::numeric, r ->> 'descripcion', v_g.visitas);
          res := greatest(res, 1);
        end if;
      else
        update public.fidelizacion_recompensas set estado = 'revocada', revocada_at = now()
         where tarjeta_id = p_tarjeta and ciclo = v_t.ciclo and posicion = k and estado = 'disponible';
      end if;
    end loop;
    exit when v_n < v_g.visitas - 1;
    -- Final: cierra el ciclo con N-1 sellos y empieza una tarjeta nueva.
    select array_agg(id) into v_ids from (
      select id from public.fidelizacion_sellos
       where tarjeta_id = p_tarjeta and anulado_at is null and ciclo is null
       order by dia, creado_at limit v_g.visitas - 1) s;
    select x into r from jsonb_array_elements(v_g.recompensas) x where (x ->> 'visita')::int = v_g.visitas limit 1;
    insert into public.fidelizacion_recompensas (tarjeta_id, business_id, ciclo, posicion, final, tipo, valor, descripcion, visitas)
    values (p_tarjeta, v_t.business_id, v_t.ciclo, v_g.visitas, true, coalesce(r ->> 'tipo', 'servicio'), nullif(r ->> 'valor', '')::numeric,
            coalesce(r ->> 'descripcion', v_g.recompensa), v_g.visitas);
    update public.fidelizacion_sellos set ciclo = v_t.ciclo where id = any (v_ids);
    update public.fidelizacion_tarjetas set ciclo = ciclo + 1 where id = p_tarjeta;
    res := 2;
  end loop;
  return res;
end $function$;

-- Procesa un día de un cliente en una sucursal (antes, sin sucursal: se reemplaza).
DROP FUNCTION IF EXISTS public._fid_procesar(uuid, uuid, date, uuid);
CREATE OR REPLACE FUNCTION public._fid_procesar(p_business uuid, p_client uuid, p_dia date, p_payment uuid, p_branch uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_g public.fidelizacion_programas;
  v_rama uuid := public._sucursal_del_negocio(p_business, p_branch);
  v_t uuid;
  v_p public.payments;
begin
  if p_business is null or p_client is null or p_dia is null or v_rama is null then return; end if;
  select * into v_g from public.fidelizacion_programas where business_id = p_business and branch_id = v_rama;
  if v_g.business_id is null then return; end if;
  select id into v_t from public.fidelizacion_tarjetas where business_id = p_business and branch_id = v_rama and client_id = p_client;
  if v_t is null then
    if not v_g.activo or v_g.modalidad = 'seleccionados' or p_payment is null then return; end if;
    select * into v_p from public.payments where id = p_payment;
    if v_p.id is null or not public._fid_pago_valido(v_p, v_g) then return; end if;
    if v_g.activado_at is null or public._fid_momento(v_p) < v_g.activado_at then return; end if;
    if exists (select 1 from public.clients c where c.id = p_client and (c.es_generico or c.business_id <> p_business)) then return; end if;
    -- «Clientes nuevos»: solo si no tiene cobros de días anteriores en esta sucursal.
    if v_g.modalidad = 'nuevos' and exists (
      select 1 from public.payments q
       where q.business_id = p_business and q.client_id = p_client and q.status = 'cobrado'
         and public._sucursal_del_negocio(q.business_id, q.branch_id) = v_rama
         and coalesce(q.payment_type, 'service') = 'service' and public._fid_dia(q) < p_dia) then
      return;
    end if;
    insert into public.fidelizacion_tarjetas (business_id, branch_id, client_id, activada_at, origen)
    values (p_business, v_rama, p_client, least(now(), public._fid_momento(v_p)), 'automatica')
    on conflict (business_id, branch_id, client_id) do nothing;
    select id into v_t from public.fidelizacion_tarjetas where business_id = p_business and branch_id = v_rama and client_id = p_client;
  end if;
  perform public._fid_reevaluar(v_t, p_dia);
end $function$;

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
end $function$;

CREATE OR REPLACE FUNCTION public._fid_trg_pago()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  begin
    if tg_op in ('UPDATE', 'DELETE') and old.client_id is not null then
      perform public._fid_procesar(old.business_id, old.client_id, public._fid_dia(old), null, old.branch_id);
    end if;
    if tg_op in ('INSERT', 'UPDATE') and new.client_id is not null then
      perform public._fid_procesar(new.business_id, new.client_id, public._fid_dia(new), new.id, new.branch_id);
    end if;
  exception when others then
    -- Nunca frenar un cobro por la fidelización.
    raise warning 'fidelizacion (pago): %', sqlerrm;
  end;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public._fid_trg_turno()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record;
begin
  begin
    for r in select p.id, p.business_id, p.client_id, p.branch_id, public._fid_dia(p) dia from public.payments p
              where p.appointment_id = new.id and p.client_id is not null loop
      perform public._fid_procesar(r.business_id, r.client_id, r.dia, r.id, r.branch_id);
    end loop;
  exception when others then
    raise warning 'fidelizacion (turno): %', sqlerrm;
  end;
  return null;
end $function$;

-- ── Ficha del cliente (equipo) ──────────────────────────────────────────────────────────────────────────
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
    'programa', public._fid_programa_json(v_g),
    'tarjeta', case when v_t is null then null else public._fid_estado(v_t, true) end,
    'generico', v_c.es_generico,
    'email', case when public._fid_email_valido(v_c.email) then btrim(v_c.email) end,
    'acepta_correos', v_c.fidelizacion_correos,
    'slug', public._fid_slug_de(v_c.business_id, v_rama),
    'negocio', public._fid_negocio_json(v_c.business_id, v_rama));
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_cliente(p_client uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.fidelizacion_cliente(p_client, null::uuid) $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_activar(p_client uuid, p_branch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_c public.clients;
  v_rama uuid;
  v_t uuid;
begin
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null or not public.user_is_business_member(v_c.business_id) then raise exception 'sin_acceso'; end if;
  if v_c.es_generico then raise exception 'ficha_generica'; end if;
  v_rama := public._sucursal_del_negocio(v_c.business_id, p_branch);
  if not exists (select 1 from public.fidelizacion_programas where business_id = v_c.business_id and branch_id = v_rama and activo) then
    raise exception 'programa_inactivo';
  end if;
  insert into public.fidelizacion_tarjetas (business_id, branch_id, client_id, activada_at, origen, activada_por)
  values (v_c.business_id, v_rama, v_c.id, now(), 'manual', auth.uid())
  on conflict (business_id, branch_id, client_id) do nothing
  returning id into v_t;
  if v_t is not null then perform public._fid_encolar(v_t, 'activada'); end if;
  return public.fidelizacion_cliente(p_client, v_rama);
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_activar(p_client uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.fidelizacion_activar(p_client, null::uuid) $function$;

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
  if not public._fid_email_valido(v_c.email) then raise exception 'sin_correo'; end if;
  -- Pedido explícito del negocio: vuelve a habilitar los correos de la tarjeta.
  update public.clients set fidelizacion_correos = true where id = p_client and not fidelizacion_correos;
  return public._fid_encolar(v_t, 'tarjeta');
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_enviar(p_client uuid)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.fidelizacion_enviar(p_client, null::uuid) $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_ultimo_sello(p_client uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_c public.clients;
  v_s public.fidelizacion_sellos;
  v_t public.fidelizacion_tarjetas;
  v_g public.fidelizacion_programas;
  v_e jsonb;
begin
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null or not public.user_is_business_member(v_c.business_id) then return null; end if;
  select s.* into v_s from public.fidelizacion_sellos s join public.fidelizacion_tarjetas t on t.id = s.tarjeta_id
   where t.client_id = p_client and s.anulado_at is null and s.creado_at > now() - interval '3 minutes'
     and t.business_id = v_c.business_id
   order by s.creado_at desc limit 1;
  if v_s.id is null then return null; end if;
  select * into v_t from public.fidelizacion_tarjetas where id = v_s.tarjeta_id;
  select * into v_g from public.fidelizacion_programas where business_id = v_t.business_id and branch_id = v_t.branch_id;
  v_e := public._fid_estado(v_s.tarjeta_id, false);
  return jsonb_build_object('nombre', v_c.full_name, 'visitas', v_g.visitas, 'recompensa', v_g.recompensa, 'recompensas', v_g.recompensas,
    'usadas', v_e -> 'usadas',
    'diseno', v_g.diseno, 'negocio', public._fid_negocio_json(v_t.business_id, v_t.branch_id),
    'correo', v_g.correo,
    'sellos', v_e -> 'sellos', 'disponibles', v_e -> 'disponibles',
    'completo', v_s.ciclo is not null,
    'email', case when public._fid_email_valido(v_c.email) then btrim(v_c.email) end,
    'acepta_correos', v_c.fidelizacion_correos);
end $function$;

-- ── Programa y panel (equipo) ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fidelizacion_programa(p_business uuid, p_branch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_g public.fidelizacion_programas;
  v_rama uuid := public._sucursal_del_negocio(p_business, p_branch);
begin
  if not public.user_is_business_member(p_business) then raise exception 'sin_acceso'; end if;
  select * into v_g from public.fidelizacion_programas where business_id = p_business and branch_id = v_rama;
  return jsonb_build_object('programa', public._fid_programa_json(v_g),
    'puede_configurar', public._fid_admin(p_business),
    'slug', public._fid_slug_de(p_business, v_rama),
    'negocio', public._fid_negocio_json(p_business, v_rama));
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_programa(p_business uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.fidelizacion_programa(p_business, null::uuid) $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_programa_guardar(p_business uuid, p_datos jsonb, p_branch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_g public.fidelizacion_programas;
  v_rama uuid := public._sucursal_del_negocio(p_business, p_branch);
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
  insert into public.fidelizacion_programas as g (business_id, branch_id, activo, visitas, recompensas, recompensa, servicios, profesional_tarjeta, modalidad, correo, diseno, activado_at, actualizado_at)
  values (p_business, v_rama, v_activo, v_visitas, v_recompensas,
          (select x ->> 'descripcion' from jsonb_array_elements(v_recompensas) x where (x ->> 'visita')::int = v_visitas),
          coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_datos -> 'servicios', '[]'::jsonb)) x), '{}'),
          case when p_datos ->> 'profesional_tarjeta' = 'mismo' then 'mismo' else 'cualquiera' end,
          coalesce(p_datos ->> 'modalidad', 'nuevos'),
          coalesce(p_datos ->> 'correo', 'cada_sello'),
          v_diseno,
          case when v_activo then now() end,
          now())
  on conflict (business_id, branch_id) do update set
    activo = excluded.activo, visitas = excluded.visitas, recompensas = excluded.recompensas,
    recompensa = excluded.recompensa, servicios = excluded.servicios,
    -- Si el pedido no trae la opción (pantallas viejas), se conserva la que había.
    profesional_tarjeta = case when p_datos ? 'profesional_tarjeta' then excluded.profesional_tarjeta else g.profesional_tarjeta end,
    modalidad = excluded.modalidad,
    correo = excluded.correo, diseno = excluded.diseno,
    activado_at = coalesce(g.activado_at, excluded.activado_at), actualizado_at = now()
  returning * into v_g;
  -- Con la configuración nueva, las tarjetas de esta sucursal que ya llegan a una recompensa la habilitan.
  for r in select id from public.fidelizacion_tarjetas where business_id = p_business and branch_id = v_rama loop
    if public._fid_formar_recompensas(r.id) > 0 then perform public._fid_encolar(r.id, 'recompensa'); end if;
  end loop;
  return public._fid_programa_json(v_g);
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_programa_guardar(p_business uuid, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.fidelizacion_programa_guardar(p_business, p_datos, null::uuid) $function$;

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
    'participantes', (select count(*) from public.fidelizacion_tarjetas where business_id = p_business and branch_id = v_rama),
    'sellos', (select count(*) from public.fidelizacion_sellos s join public.fidelizacion_tarjetas t on t.id = s.tarjeta_id
                where t.business_id = p_business and t.branch_id = v_rama and s.anulado_at is null),
    'disponibles', (select count(*) from public.fidelizacion_recompensas r join public.fidelizacion_tarjetas t on t.id = r.tarjeta_id
                     where t.business_id = p_business and t.branch_id = v_rama and r.estado = 'disponible'),
    'canjeadas', (select count(*) from public.fidelizacion_recompensas r join public.fidelizacion_tarjetas t on t.id = r.tarjeta_id
                   where t.business_id = p_business and t.branch_id = v_rama and r.estado = 'canjeada'),
    'clientes', coalesce((
      select jsonb_agg(x order by (x ->> 'disponibles')::int desc, (x ->> 'sellos')::int desc, x ->> 'nombre')
        from (
          select jsonb_build_object('client_id', c.id, 'nombre', c.full_name, 'telefono', c.phone,
                   'sellos', (select count(*) from public.fidelizacion_sellos s where s.tarjeta_id = t.id and s.anulado_at is null and s.ciclo is null),
                   'disponibles', (select count(*) from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'disponible'),
                   'activada_at', t.activada_at) x
            from public.fidelizacion_tarjetas t join public.clients c on c.id = t.client_id
           where t.business_id = p_business and t.branch_id = v_rama
             and (v_q is null or lower(c.full_name) like '%' || v_q || '%' or coalesce(c.phone, '') like '%' || v_q || '%'
                  or lower(coalesce(c.email, '')) like '%' || v_q || '%')
           limit 300) y), '[]'::jsonb),
    'visitas', v_g.visitas);
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_panel(p_business uuid, p_buscar text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.fidelizacion_panel(p_business, p_buscar, null::uuid) $function$;

-- ── Páginas públicas y correos ──────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fidelizacion_publica(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_s record;
  v_g public.fidelizacion_programas;
begin
  select * into v_s from public._fid_slug(p_slug);
  if v_s.business_id is null or v_s.branch_id is null then return null; end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_s.business_id and branch_id = v_s.branch_id;
  if v_g.business_id is null then return jsonb_build_object('negocio', public._fid_negocio_json(v_s.business_id, v_s.branch_id), 'programa', null); end if;
  return jsonb_build_object('negocio', public._fid_negocio_json(v_s.business_id, v_s.branch_id),
    'programa', jsonb_build_object('activo', v_g.activo, 'visitas', v_g.visitas, 'recompensa', v_g.recompensa, 'recompensas', v_g.recompensas,
      'diseno', v_g.diseno, 'inscripcion', v_g.activo and v_g.modalidad in ('nuevos', 'todos')));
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
    'programa', jsonb_build_object('activo', v_g.activo, 'visitas', v_g.visitas, 'recompensa', v_g.recompensa, 'recompensas', v_g.recompensas, 'diseno', v_g.diseno),
    'cliente', split_part(btrim(v_c.full_name), ' ', 1),
    'sellos', v_e -> 'sellos', 'disponibles', v_e -> 'disponibles', 'canjeadas', v_e -> 'canjeadas', 'usadas', v_e -> 'usadas', 'profesional', v_e -> 'profesional',
    'activada_at', v_t.activada_at,
    -- Historial sin nombres del equipo.
    'historial', coalesce((select jsonb_agg(h - 'detalle' || case when h ->> 'tipo' in ('recompensa', 'canje') then jsonb_build_object('detalle', split_part(h ->> 'detalle', ' · ', 1)) else '{}'::jsonb end)
                             from jsonb_array_elements(v_e -> 'historial') h where h ->> 'tipo' <> 'activada'), '[]'::jsonb),
    'tiene_correo', public._fid_email_valido(v_c.email),
    'acepta_correos', v_c.fidelizacion_correos);
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_codigo_crear(p_slug text, p_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_s record;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_codigo text := lpad((floor(random() * 1000000))::int::text, 6, '0');
  v_id uuid := gen_random_uuid();
begin
  select * into v_s from public._fid_slug(p_slug);
  if v_s.business_id is null or v_s.branch_id is null or not exists (
       select 1 from public.fidelizacion_programas g where g.business_id = v_s.business_id and g.branch_id = v_s.branch_id and g.activo)
     or not public._fid_email_valido(v_email) then
    return null;
  end if;
  -- Límites: 3 códigos por correo cada 15 minutos y 60 por negocio por hora.
  if (select count(*) from public.fidelizacion_codigos where business_id = v_s.business_id and email = v_email and creado_at > now() - interval '15 minutes') >= 3
     or (select count(*) from public.fidelizacion_codigos where business_id = v_s.business_id and creado_at > now() - interval '1 hour') >= 60 then
    return null;
  end if;
  insert into public.fidelizacion_codigos (id, business_id, branch_id, email, codigo_hash, vence_at)
  values (v_id, v_s.business_id, v_s.branch_id, v_email, encode(extensions.digest(v_codigo || ':' || v_id::text, 'sha256'), 'hex'), now() + interval '15 minutes');
  return jsonb_build_object('codigo', v_codigo, 'email', v_email, 'negocio', public._fid_negocio_json(v_s.business_id, v_s.branch_id));
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_verificar(p_slug text, p_email text, p_codigo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_s record;
  v_b uuid;
  v_rama uuid;
  v_g public.fidelizacion_programas;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_k public.fidelizacion_codigos;
  v_c public.clients;
  v_t public.fidelizacion_tarjetas;
begin
  select * into v_s from public._fid_slug(p_slug);
  v_b := v_s.business_id;
  v_rama := v_s.branch_id;
  select * into v_g from public.fidelizacion_programas where business_id = v_b and branch_id = v_rama;
  if v_g.business_id is null or not v_g.activo then return jsonb_build_object('estado', 'inactivo'); end if;
  select * into v_k from public.fidelizacion_codigos
   where business_id = v_b and branch_id = v_rama and email = v_email and usado_at is null and verificado_at is null
   order by creado_at desc limit 1 for update;
  if v_k.id is null or v_k.vence_at < now() then return jsonb_build_object('estado', 'vencido'); end if;
  if v_k.intentos >= 5 then return jsonb_build_object('estado', 'bloqueado'); end if;
  if encode(extensions.digest(btrim(coalesce(p_codigo, '')) || ':' || v_k.id::text, 'sha256'), 'hex') <> v_k.codigo_hash then
    update public.fidelizacion_codigos set intentos = intentos + 1 where id = v_k.id;
    return jsonb_build_object('estado', 'incorrecto', 'restantes', 4 - v_k.intentos);
  end if;
  update public.fidelizacion_codigos set verificado_at = now() where id = v_k.id;

  -- Ficha existente con ese correo (si hay varias, la que ya tiene tarjeta en esta sucursal o la más usada).
  select c.* into v_c from public.clients c
    left join public.fidelizacion_tarjetas t on t.client_id = c.id and t.branch_id = v_rama
   where c.business_id = v_b and not c.es_generico and lower(btrim(coalesce(c.email, ''))) = v_email
   order by (t.id is not null) desc, coalesce(c.total_visits, 0) desc, c.created_at
   limit 1;
  if v_c.id is not null then
    update public.fidelizacion_codigos set usado_at = now() where id = v_k.id;
    select * into v_t from public.fidelizacion_tarjetas where client_id = v_c.id and business_id = v_b and branch_id = v_rama;
    if v_t.id is not null then return jsonb_build_object('estado', 'tarjeta', 'token', v_t.token); end if;
    -- Sin tarjeta: «Todos» la activa; «Nuevos» solo si todavía no tuvo visitas en esta sucursal.
    if v_g.modalidad = 'todos' or (v_g.modalidad = 'nuevos' and not exists (
         select 1 from public.payments q where q.client_id = v_c.id and q.status = 'cobrado'
            and public._sucursal_del_negocio(q.business_id, q.branch_id) = v_rama
            and coalesce(q.payment_type, 'service') = 'service')) then
      insert into public.fidelizacion_tarjetas (business_id, branch_id, client_id, activada_at, origen)
      values (v_b, v_rama, v_c.id, now(), 'qr') returning * into v_t;
      perform public._fid_encolar(v_t.id, 'activada');
      return jsonb_build_object('estado', 'tarjeta', 'token', v_t.token);
    end if;
    return jsonb_build_object('estado', 'sin_tarjeta');
  end if;
  if v_g.modalidad in ('nuevos', 'todos') then return jsonb_build_object('estado', 'inscribir', 'ticket', v_k.id); end if;
  update public.fidelizacion_codigos set usado_at = now() where id = v_k.id;
  return jsonb_build_object('estado', 'sin_ficha');
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_inscribir(p_ticket uuid, p_nombre text, p_telefono text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_k public.fidelizacion_codigos;
  v_g public.fidelizacion_programas;
  v_rama uuid;
  v_nombre text := left(btrim(regexp_replace(coalesce(p_nombre, ''), '\s+', ' ', 'g')), 80);
  v_tel text := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
  v_c uuid;
  v_t public.fidelizacion_tarjetas;
begin
  select * into v_k from public.fidelizacion_codigos where id = p_ticket for update;
  if v_k.id is null or v_k.verificado_at is null or v_k.usado_at is not null or v_k.verificado_at < now() - interval '30 minutes' then
    return jsonb_build_object('estado', 'vencido');
  end if;
  v_rama := public._sucursal_del_negocio(v_k.business_id, v_k.branch_id);
  select * into v_g from public.fidelizacion_programas where business_id = v_k.business_id and branch_id = v_rama;
  if not coalesce(v_g.activo, false) or v_g.modalidad not in ('nuevos', 'todos') then return jsonb_build_object('estado', 'inactivo'); end if;
  if length(v_nombre) < 2 then return jsonb_build_object('estado', 'nombre'); end if;
  if v_tel <> '' and length(v_tel) < 8 then return jsonb_build_object('estado', 'telefono'); end if;
  -- Sin fichas duplicadas: si el teléfono ya está en otra ficha, se resuelve en el local.
  if v_tel <> '' and exists (select 1 from public.clients c where c.business_id = v_k.business_id and not c.es_generico
                               and right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) = right(v_tel, 8)) then
    return jsonb_build_object('estado', 'telefono_existente');
  end if;
  select id into v_c from public.clients where business_id = v_k.business_id and not es_generico and lower(btrim(coalesce(email, ''))) = v_k.email limit 1;
  if v_c is null then
    insert into public.clients (business_id, full_name, phone, email, origen, source)
    values (v_k.business_id, v_nombre, nullif(v_tel, ''), v_k.email, 'online', 'fidelizacion') returning id into v_c;
  end if;
  update public.fidelizacion_codigos set usado_at = now() where id = v_k.id;
  insert into public.fidelizacion_tarjetas (business_id, branch_id, client_id, activada_at, origen)
  values (v_k.business_id, v_rama, v_c, now(), 'qr')
  on conflict (business_id, branch_id, client_id) do nothing;
  select * into v_t from public.fidelizacion_tarjetas where business_id = v_k.business_id and branch_id = v_rama and client_id = v_c;
  perform public._fid_encolar(v_t.id, 'activada');
  return jsonb_build_object('estado', 'tarjeta', 'token', v_t.token);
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
    'business_email', b.email,
    'programa', jsonb_build_object('visitas', g.visitas, 'recompensa', g.recompensa, 'recompensas', g.recompensas, 'diseno', g.diseno),
    'estado', public._fid_estado(t.id, false) - 'historial',
    'valido', public._fid_email_valido(c.email) and c.fidelizacion_correos and g.activo)), '[]'::jsonb)
    into v
    from reclamados r
    join public.fidelizacion_tarjetas t on t.id = r.tarjeta_id
    join public.clients c on c.id = t.client_id
    join public.businesses b on b.id = t.business_id
    join public.fidelizacion_programas g on g.business_id = t.business_id and g.branch_id = t.branch_id;
  return v;
end $function$;

-- ── Permisos ────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function public._fid_slug(text) from public, anon, authenticated;
revoke all on function public._fid_slug_de(uuid, uuid) from public, anon, authenticated;
revoke all on function public._fid_negocio_json(uuid, uuid) from public, anon, authenticated;
revoke all on function public._fid_procesar(uuid, uuid, date, uuid, uuid) from public, anon, authenticated;
revoke all on function public.fidelizacion_cliente(uuid, uuid) from public, anon;
revoke all on function public.fidelizacion_activar(uuid, uuid) from public, anon;
revoke all on function public.fidelizacion_enviar(uuid, uuid) from public, anon;
revoke all on function public.fidelizacion_programa(uuid, uuid) from public, anon;
revoke all on function public.fidelizacion_programa_guardar(uuid, jsonb, uuid) from public, anon;
revoke all on function public.fidelizacion_panel(uuid, text, uuid) from public, anon;
grant execute on function public.fidelizacion_cliente(uuid, uuid) to authenticated;
grant execute on function public.fidelizacion_activar(uuid, uuid) to authenticated;
grant execute on function public.fidelizacion_enviar(uuid, uuid) to authenticated;
grant execute on function public.fidelizacion_programa(uuid, uuid) to authenticated;
grant execute on function public.fidelizacion_programa_guardar(uuid, jsonb, uuid) to authenticated;
grant execute on function public.fidelizacion_panel(uuid, text, uuid) to authenticated;

-- Suscripciones: el negocio elige el plan de cada sucursal y cuántos planes contrata (Individual, Equipo, Negocio).
-- * Cada sucursal activa tiene su plan elegido (sucursal_planes). Las existentes arrancan con el plan que ya les
--   correspondía por integrantes; las nuevas o reactivadas toman un lugar reservado libre o, si no hay, el plan por integrantes.
-- * Se pueden contratar planes de más (lugares reservados para una próxima sucursal); se pagan igual.
-- * No se puede contratar menos planes que sucursales activas, ni dejar una sucursal en un plan con menos integrantes
--   de los que tiene. Sumar integrantes por encima del plan se rechaza (salvo negocios sin cargo).
-- * Los cambios entran en el próximo pago (no hay cobros proporcionales). Deshabilitar una sucursal no borra nada.
-- Vale para todo negocio y sucursal, actuales y futuros.

create table public.sucursal_planes (
  branch_id uuid primary key references public.branches(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  plan text not null check (plan in ('individual', 'equipo', 'negocio')),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index sucursal_planes_business_idx on public.sucursal_planes (business_id);
create table public.negocio_planes_cupos (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  individual int not null default 0 check (individual between 0 and 50),
  equipo int not null default 0 check (equipo between 0 and 50),
  negocio int not null default 0 check (negocio between 0 and 50),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.sucursal_planes enable row level security;
alter table public.negocio_planes_cupos enable row level security;
revoke all on public.sucursal_planes, public.negocio_planes_cupos from anon, authenticated;

-- Integrantes que ocupan lugar en una sucursal (activos e invitados pendientes), para validar el plan.
create or replace function public._sucursal_integrantes_ocupados(p_branch uuid)
returns int language sql stable security definer set search_path = public as $$
  select 1 + count(distinct coalesce(tm.auth_user_id::text, lower(tm.email), tm.id::text))::int
    from branches br
    join businesses b on b.id = br.business_id
    join team_members tm on tm.business_id = br.business_id
   where br.id = p_branch
     and lower(coalesce(tm.status, 'active')) in ('active', 'invited')
     and tm.auth_user_id is distinct from b.owner_id
     and coalesce(tm.role, '') <> 'owner'
     and (tm.branch_id = br.id or (tm.branch_id is null and coalesce(br.is_principal, false)))
$$;
revoke all on function public._sucursal_integrantes_ocupados(uuid) from public, anon, authenticated;

create or replace function public._plan_max(p_plan text)
returns int language sql stable security definer set search_path = public as $$
  select case p_plan when 'individual' then c.max_individual when 'equipo' then c.max_equipo else null end
    from public._config_comercial_vigente() c
$$;
revoke all on function public._plan_max(text) from public, anon, authenticated;

-- Las sucursales activas de hoy quedan con el plan que ya les correspondía (no cambia ningún importe).
insert into public.sucursal_planes (branch_id, business_id, plan)
select br.id, br.business_id,
       case when x.n <= c.max_individual then 'individual' when x.n <= c.max_equipo then 'equipo' else 'negocio' end
  from public.branches br
  cross join public._config_comercial_vigente() c
  cross join lateral (select public._sucursal_integrantes_ocupados(br.id) as n) x
 where coalesce(br.is_active, true)
on conflict (branch_id) do nothing;

create or replace function public._suscripcion_estado(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_cfg clippr_config_comercial;
  v_b businesses;
  v_tz text;
  v_hoy date;
  v_suc int;
  v_ext int;
  v_prueba_hasta date;
  v_pagado_hasta date;
  v_ultimo_pago timestamptz;
  v_vence date;
  v_gracia_hasta date;
  v_especial numeric;
  v_detalle jsonb;
  v_bruto numeric;
  v_desc numeric := 0;
  v_estado text;
  v_ultimo jsonb;
  v_reservas jsonb;
begin
  select * into v_b from businesses where id = p_business;
  if not found then return null; end if;
  v_cfg := _config_comercial_vigente();
  v_tz := coalesce(nullif(v_b.timezone, ''), 'America/Argentina/Buenos_Aires');
  v_hoy := (now() at time zone v_tz)::date;

  select coalesce(sum(c.valor), 0)::int into v_ext from negocio_condiciones c
   where c.business_id = p_business and c.tipo = 'extension_prueba' and c.baja_at is null;
  v_prueba_hasta := (v_b.created_at at time zone v_tz)::date + v_cfg.dias_prueba + v_ext - 1;
  select max(periodo_hasta), max(created_at) into v_pagado_hasta, v_ultimo_pago
    from suscripcion_cobros where business_id = p_business and estado = 'aprobado';
  v_vence := greatest(v_prueba_hasta, coalesce(v_pagado_hasta, v_prueba_hasta));
  v_gracia_hasta := v_vence + v_cfg.dias_gracia;

  select c.valor into v_especial from negocio_condiciones c
   where c.business_id = p_business and c.tipo = 'precio_especial'
     and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)
   order by c.created_at desc limit 1;

  -- Plan de cada sucursal activa: el elegido por el negocio (sucursal_planes); si no hay, el que corresponde por integrantes.
  -- Lugares reservados: planes contratados de más (negocio_planes_cupos) que esperan una sucursal nueva; se pagan igual.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'nombre', s.name, 'principal', s.principal, 'integrantes', s.n, 'plan', s.plan,
           'precio', coalesce(v_especial, case s.plan when 'individual' then v_cfg.precio_individual
                                                    when 'equipo' then v_cfg.precio_equipo else v_cfg.precio_negocio end),
           'nueva', v_pagado_hasta is not null and s.created_at > v_ultimo_pago,
           'reservado', false,
           'excede', s.n > case s.plan when 'individual' then v_cfg.max_individual when 'equipo' then v_cfg.max_equipo else 2147483647 end)
           order by s.principal desc, s.created_at), '[]'::jsonb)
    into v_detalle
    from (select br.id, br.name, br.created_at, coalesce(br.is_principal, false) as principal, x.n,
                 coalesce(sp.plan, case when x.n <= v_cfg.max_individual then 'individual'
                                        when x.n <= v_cfg.max_equipo then 'equipo' else 'negocio' end) as plan
            from branches br
            left join sucursal_planes sp on sp.branch_id = br.id,
            lateral (select public._sucursal_integrantes(br.id) as n) x
           where br.business_id = p_business and coalesce(br.is_active, true)) s;

  select coalesce(jsonb_agg(jsonb_build_object('id', null, 'nombre', 'Lugar reservado', 'principal', false, 'integrantes', 0,
           'plan', r.plan, 'precio', coalesce(v_especial, case r.plan when 'individual' then v_cfg.precio_individual
                                                    when 'equipo' then v_cfg.precio_equipo else v_cfg.precio_negocio end),
           'nueva', false, 'reservado', true, 'excede', false)), '[]'::jsonb)
    into v_reservas
    from (select p.plan, greatest(coalesce(case p.plan when 'individual' then c.individual when 'equipo' then c.equipo else c.negocio end, 0)
                   - (select count(*) from jsonb_array_elements(v_detalle) d where d->>'plan' = p.plan), 0) as libres
            from (values ('negocio'), ('equipo'), ('individual')) p(plan)
            left join negocio_planes_cupos c on c.business_id = p_business) r,
         generate_series(1, r.libres) g;

  if jsonb_array_length(v_detalle) = 0 then
    v_detalle := jsonb_build_array(jsonb_build_object('id', null, 'nombre', 'Sucursal principal', 'principal', true,
                   'integrantes', 1, 'plan', 'individual', 'precio', coalesce(v_especial, v_cfg.precio_individual), 'nueva', false,
                   'reservado', false, 'excede', false));
  end if;
  v_detalle := v_detalle || v_reservas;
  v_suc := (select count(*) from jsonb_array_elements(v_detalle) d where not (d->>'reservado')::boolean)::int;
  -- Lo que entra en el próximo pago: todas las sucursales (las nuevas no pagan hasta el vencimiento, que es justo cuando se paga).
  select coalesce(sum((d->>'precio')::numeric), 0) into v_bruto from jsonb_array_elements(v_detalle) d;

  select case when c.tipo = 'descuento_pct' then round(v_bruto * least(c.valor, 100) / 100, 2) else least(c.valor, v_bruto) end
    into v_desc
    from negocio_condiciones c
   where c.business_id = p_business and c.tipo in ('descuento_pct', 'descuento_monto')
     and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)
   order by c.created_at desc limit 1;
  v_desc := coalesce(v_desc, 0);

  if exists (select 1 from negocio_condiciones c where c.business_id = p_business and c.tipo = 'suspension'
               and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)) then
    v_estado := 'suspendida';
  elsif exists (select 1 from negocio_condiciones c where c.business_id = p_business and c.tipo = 'sin_cargo'
               and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)) then
    v_estado := 'sin_cargo';
  elsif v_hoy <= v_vence then
    v_estado := case when v_pagado_hasta is not null and v_pagado_hasta >= v_hoy then 'activa' else 'prueba' end;
  elsif v_hoy <= v_gracia_hasta then
    v_estado := 'gracia';
  else
    v_estado := 'solo_lectura';
  end if;

  select jsonb_build_object('fecha', c.created_at, 'monto', c.monto, 'medio', c.medio, 'hasta', c.periodo_hasta)
    into v_ultimo from suscripcion_cobros c
   where c.business_id = p_business and c.estado = 'aprobado' order by c.created_at desc limit 1;

  return jsonb_build_object(
    'estado', v_estado,
    'hoy', v_hoy,
    'sucursales', v_suc,
    'detalle', v_detalle,
    'precio_especial', v_especial,
    'planes', jsonb_build_object(
      'individual', jsonb_build_object('precio', v_cfg.precio_individual, 'max', v_cfg.max_individual),
      'equipo', jsonb_build_object('precio', v_cfg.precio_equipo, 'max', v_cfg.max_equipo),
      'negocio', jsonb_build_object('precio', v_cfg.precio_negocio, 'max', null)),
    'cupos', (select jsonb_build_object('individual', count(*) filter (where d->>'plan' = 'individual'),
                                        'equipo', count(*) filter (where d->>'plan' = 'equipo'),
                                        'negocio', count(*) filter (where d->>'plan' = 'negocio'))
                from jsonb_array_elements(v_detalle) d),
    'bruto', v_bruto,
    'descuento', v_desc,
    'monto_mensual', greatest(v_bruto - v_desc, 0),
    'prueba_hasta', v_prueba_hasta,
    'pagado_hasta', v_pagado_hasta,
    'vence', v_vence,
    'gracia_hasta', v_gracia_hasta,
    'dias_restantes', v_vence - v_hoy,
    'dias_prueba', v_cfg.dias_prueba,
    'dias_gracia', v_cfg.dias_gracia,
    'ultimo_cobro', v_ultimo);
end $$;

-- Sucursal nueva o reactivada sin plan: toma un lugar reservado libre (el mayor) o el plan por integrantes.
create or replace function public._sucursal_plan_inicial()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_plan text; v_n int; v_c negocio_planes_cupos;
begin
  if not coalesce(new.is_active, true) or exists (select 1 from sucursal_planes where branch_id = new.id) then return new; end if;
  select * into v_c from negocio_planes_cupos where business_id = new.business_id;
  if found then
    select p.plan into v_plan
      from (values ('negocio', v_c.negocio, 1), ('equipo', v_c.equipo, 2), ('individual', v_c.individual, 3)) p(plan, cupo, orden)
     where p.cupo > (select count(*) from sucursal_planes sp join branches b on b.id = sp.branch_id
                      where sp.business_id = new.business_id and sp.plan = p.plan and coalesce(b.is_active, true) and b.id <> new.id)
     order by p.orden limit 1;
  end if;
  if v_plan is null then
    v_n := public._sucursal_integrantes_ocupados(new.id);
    v_plan := case when v_n <= coalesce(public._plan_max('individual'), 1) then 'individual'
                   when v_n <= coalesce(public._plan_max('equipo'), 3) then 'equipo' else 'negocio' end;
  end if;
  insert into sucursal_planes (branch_id, business_id, plan) values (new.id, new.business_id, v_plan) on conflict do nothing;
  return new;
end $$;
revoke all on function public._sucursal_plan_inicial() from public, anon, authenticated;
create trigger sucursal_plan_inicial after insert or update of is_active on public.branches
  for each row execute function public._sucursal_plan_inicial();

-- Sumar o mover integrantes: no se puede superar el plan de la sucursal (salvo negocio sin cargo).
create or replace function public._integrante_respeta_plan()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_branch uuid; v_nombre text; v_plan text; v_max int;
begin
  if lower(coalesce(new.status, 'active')) not in ('active', 'invited') or coalesce(new.role, '') = 'owner' then return new; end if;
  if tg_op = 'UPDATE' and new.branch_id is not distinct from old.branch_id
     and lower(coalesce(old.status, 'active')) in ('active', 'invited') then return new; end if;
  select br.id, br.name, sp.plan into v_branch, v_nombre, v_plan
    from branches br join sucursal_planes sp on sp.branch_id = br.id
   where br.business_id = new.business_id
     and (br.id = new.branch_id or (new.branch_id is null and coalesce(br.is_principal, false)))
   limit 1;
  if v_branch is null then return new; end if;
  v_max := public._plan_max(v_plan);
  if v_max is null or public._sucursal_integrantes_ocupados(v_branch) <= v_max then return new; end if;
  if exists (select 1 from negocio_condiciones c where c.business_id = new.business_id and c.tipo = 'sin_cargo' and c.baja_at is null
               and c.desde <= current_date and (c.hasta is null or c.hasta >= current_date)) then return new; end if;
  raise exception 'El plan % de % permite hasta % integrantes (incluido el dueño). Cambiá el plan desde Configuración → Mi suscripción para sumar más.',
    initcap(v_plan), v_nombre, v_max using errcode = 'P0001', hint = 'plan_integrantes';
end $$;
revoke all on function public._integrante_respeta_plan() from public, anon, authenticated;
create trigger integrante_respeta_plan after insert or update of status, branch_id on public.team_members
  for each row execute function public._integrante_respeta_plan();

-- Guardar planes: cantidad contratada de cada plan y plan de cada sucursal. Solo el dueño (o administración general).
create or replace function public.suscripcion_guardar_planes_v1(p_business uuid, p_cupos jsonb, p_asignacion jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_k text; v_plan text; v_br branches; v_max int; v_n int; v_cupo int; v_usados int; r record;
begin
  if not public._es_propietario_negocio(p_business) then raise exception 'sin_permiso'; end if;
  for v_k, v_plan in select key, value #>> '{}' from jsonb_each(coalesce(p_asignacion, '{}'::jsonb)) loop
    if v_plan not in ('individual', 'equipo', 'negocio') then raise exception 'plan_invalido'; end if;
    select * into v_br from branches where id = v_k::uuid and business_id = p_business and coalesce(is_active, true);
    if not found then raise exception 'sucursal_invalida'; end if;
    v_max := public._plan_max(v_plan);
    v_n := public._sucursal_integrantes_ocupados(v_br.id);
    if v_max is not null and v_n > v_max then
      raise exception 'plan_chico' using detail = format('%s tiene %s integrantes y el plan %s permite hasta %s.', v_br.name, v_n, initcap(v_plan), v_max);
    end if;
    insert into sucursal_planes (branch_id, business_id, plan, updated_by) values (v_br.id, p_business, v_plan, auth.uid())
    on conflict (branch_id) do update set plan = excluded.plan, updated_at = now(), updated_by = excluded.updated_by;
  end loop;
  for r in select p.plan from (values ('individual'), ('equipo'), ('negocio')) p(plan) loop
    v_cupo := coalesce((p_cupos->>r.plan)::int, 0);
    if v_cupo < 0 or v_cupo > 50 then raise exception 'cupos_invalidos'; end if;
    select count(*) into v_usados from sucursal_planes sp join branches b on b.id = sp.branch_id
     where sp.business_id = p_business and sp.plan = r.plan and coalesce(b.is_active, true);
    if v_cupo < v_usados then raise exception 'faltan_planes' using detail = r.plan; end if;
  end loop;
  insert into negocio_planes_cupos (business_id, individual, equipo, negocio, updated_by)
  values (p_business, coalesce((p_cupos->>'individual')::int, 0), coalesce((p_cupos->>'equipo')::int, 0), coalesce((p_cupos->>'negocio')::int, 0), auth.uid())
  on conflict (business_id) do update set individual = excluded.individual, equipo = excluded.equipo, negocio = excluded.negocio,
    updated_at = now(), updated_by = excluded.updated_by;
  insert into suscripcion_historial (business_id, accion, detalle, admin_id)
  values (p_business, 'planes_cambiados', jsonb_build_object('cupos', p_cupos, 'asignacion', p_asignacion), auth.uid());
  return public._suscripcion_estado(p_business);
end $$;
revoke all on function public.suscripcion_guardar_planes_v1(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.suscripcion_guardar_planes_v1(uuid, jsonb, jsonb) to authenticated;

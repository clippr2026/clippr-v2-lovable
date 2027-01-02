-- Cambio seguro de sucursal principal.
-- La principal usa business_settings y businesses; las demás, branch_settings. Al cambiarla se intercambian esas
-- configuraciones en una sola operación, para que cada sucursal siga con lo suyo: horarios, precios y comisiones propias,
-- señas, catálogo, página pública, contacto y caja abierta. No toca ventas, turnos, cobros, comisiones ni stock.

-- Cómo estaba todo antes de cada cambio (solo lo ve el servidor; sirve para revisar o volver atrás).
create table if not exists public.sucursal_principal_cambios (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  anterior uuid not null,
  nueva uuid not null,
  antes jsonb not null,
  hecho_por uuid,
  created_at timestamptz not null default now()
);
create index if not exists sucursal_principal_cambios_negocio on public.sucursal_principal_cambios (business_id, created_at desc);
alter table public.sucursal_principal_cambios enable row level security;
revoke all on public.sucursal_principal_cambios from public, anon, authenticated;

-- Lo que es del negocio entero (cada profesional, permisos, jornadas, clientes) y no cambia de lugar.
create or replace function public._config_es_del_negocio(p_clave text)
 returns boolean language sql immutable set search_path to 'public' as $$
  select (p_clave like '\_employee%' and p_clave not in ('_employeeCommissions', '_employeeServiceOverrides'))
      or p_clave like '\_jornada%'
      or p_clave in ('_rolePermissions', '_publicHiddenBranches', '_clientes', '_serviceEmployeeSchedules')
$$;
revoke all on function public._config_es_del_negocio(text) from public, anon, authenticated;

create or replace function public._config_objeto(p jsonb)
 returns jsonb language sql immutable set search_path to 'public' as $$
  select case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end
$$;
revoke all on function public._config_objeto(jsonb) from public, anon, authenticated;

create or replace function public.cambiar_sucursal_principal_v1(p_business uuid, p_branch uuid)
 returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_neg businesses; v_cfg business_settings; v_ant branches; v_nue branches;
  v_fila_a branch_settings; v_fila_n branch_settings;
  s jsonb; a jsonb; n jsonb; v_biz jsonb; v_a jsonb; v_n jsonb; v_marca_a jsonb; v_marca_n jsonb; k text;
begin
  if not public._es_propietario_negocio(p_business) then
    raise exception 'Solo el propietario puede cambiar la sucursal principal.';
  end if;
  -- Nadie más puede guardar configuración mientras se hace el intercambio.
  select * into v_neg from businesses where id = p_business for update;
  select * into v_cfg from business_settings where business_id = p_business for update;
  perform 1 from branches where business_id = p_business order by id for update;
  perform 1 from branch_settings where business_id = p_business order by id for update;

  select * into v_nue from branches where id = p_branch and business_id = p_business;
  if v_nue.id is null then raise exception 'No encontramos esa sucursal.'; end if;
  if not coalesce(v_nue.is_active, true) then raise exception 'Una sucursal archivada no puede ser la principal.'; end if;
  if v_nue.is_principal then return jsonb_build_object('ok', true, 'sin_cambios', true); end if;
  select * into v_ant from branches where business_id = p_business and is_principal;
  if v_ant.id is null then raise exception 'El negocio no tiene una sucursal principal.'; end if;
  if v_cfg.business_id is null then raise exception 'El negocio todavía no tiene configuración.'; end if;

  select * into v_fila_a from branch_settings where business_id = p_business and branch_id = v_ant.id;
  select * into v_fila_n from branch_settings where business_id = p_business and branch_id = v_nue.id;
  s := public._config_objeto(v_cfg.schedule);
  a := public._config_objeto(v_fila_a.schedule);
  n := public._config_objeto(v_fila_n.schedule);

  insert into sucursal_principal_cambios (business_id, anterior, nueva, antes, hecho_por)
  values (p_business, v_ant.id, v_nue.id, jsonb_build_object(
    'negocio', jsonb_build_object('name', v_neg.name, 'address', v_neg.address, 'phone', v_neg.phone, 'email', v_neg.email,
      'instagram', v_neg.instagram, 'avatar_url', v_neg.avatar_url, 'cover_url', v_neg.cover_url, 'business_start_date', v_neg.business_start_date),
    'config', s, 'senas', v_cfg.senas_config, 'sucursal_anterior', a, 'senas_anterior', v_fila_a.senas_config,
    'sucursal_nueva', n, 'senas_nueva', v_fila_n.senas_config), auth.uid());

  -- Nueva principal: lo del negocio queda y lo de la sucursal pasa a ser lo suyo (lo que no tenía, sigue sin tenerlo).
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into v_biz from jsonb_each(s) e where public._config_es_del_negocio(e.key);
  select v_biz || coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into v_biz from jsonb_each(n) e where not public._config_es_del_negocio(e.key);
  foreach k in array array['_employeeCommissions', '_employeeServiceOverrides'] loop
    if s ? k or n ? k then
      v_biz := jsonb_set(v_biz, array[k], public._config_objeto(s -> k) || public._config_objeto(n -> k));
    end if;
  end loop;
  if n ? '_serviceEmployeeSchedules' then
    v_biz := jsonb_set(v_biz, '{_serviceEmployeeSchedules}', public._config_objeto(s -> '_serviceEmployeeSchedules') || public._config_objeto(n -> '_serviceEmployeeSchedules'));
  end if;
  if (s -> '_publicVisibility') ? 'employees' then
    v_biz := jsonb_set(v_biz, '{_publicVisibility}', public._config_objeto(n -> '_publicVisibility') || jsonb_build_object('employees',
      public._config_objeto(s -> '_publicVisibility' -> 'employees') || public._config_objeto(n -> '_publicVisibility' -> 'employees')));
  end if;
  if jsonb_typeof(v_biz -> '_publicHiddenBranches') = 'array' then
    v_biz := jsonb_set(v_biz, '{_publicHiddenBranches}', (v_biz -> '_publicHiddenBranches') - v_nue.id::text);
  end if;

  -- La que deja de ser principal: se lleva lo que usaba, que estaba en la configuración del negocio.
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into v_a from jsonb_each(s) e
   where not public._config_es_del_negocio(e.key) or e.key in ('_clientes', '_serviceEmployeeSchedules');
  -- Horario semanal, reglas de reservas y promociones ya se guardaban por sucursal también en la principal.
  foreach k in array array['_promotions', '_settings', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] loop
    if a ? k then v_a := jsonb_set(v_a, array[k], a -> k); end if;
  end loop;
  v_a := jsonb_build_object('_specialDates', '{}'::jsonb) || v_a;
  -- Acuerdos de profesionales de otra sucursal: los guarda la suya.
  foreach k in array array['_employeeCommissions', '_employeeServiceOverrides'] loop
    if jsonb_typeof(v_a -> k) = 'object' then
      v_a := jsonb_set(v_a, array[k], coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(v_a -> k) e
        where not exists (select 1 from employees x where x.id::text = e.key and x.business_id = p_business and x.branch_id is distinct from v_ant.id)), '{}'::jsonb));
    end if;
  end loop;

  -- Ficha pública (nombre, fotos y contacto).
  v_marca_n := public._config_objeto(n -> '_branding');
  v_marca_a := public._config_objeto(s -> '_branding');
  v_marca_a := v_marca_a || jsonb_build_object(
    'name', v_neg.name,
    'avatar_url', coalesce(nullif(v_neg.avatar_url, ''), nullif(v_neg.logo_url, '')),
    'cover_url', v_neg.cover_url,
    'business_start_date', v_neg.business_start_date,
    'address', coalesce(nullif(v_ant.address, ''), nullif(v_marca_a ->> 'address', ''), v_neg.address),
    'phone', coalesce(nullif(v_marca_a ->> 'phone', ''), v_neg.phone),
    'email', coalesce(nullif(v_marca_a ->> 'email', ''), v_neg.email),
    'instagram', coalesce(nullif(v_marca_a ->> 'instagram', ''), v_neg.instagram));
  v_a := jsonb_set(v_a, '{_branding}', v_marca_a);

  -- La fila propia de la nueva principal queda igual, sin copias de acuerdos que después podrían quedar viejas.
  v_n := n - '_employeeCommissions' - '_employeeServiceOverrides';

  -- Marca: una app abierta con la principal anterior no puede guardar encima (ver _config_principal_vigente).
  v_biz := v_biz || jsonb_build_object('_sucursalPrincipal', v_nue.id);

  update businesses set
    name = coalesce(nullif(btrim(v_marca_n ->> 'name'), ''), name),
    avatar_url = coalesce(nullif(v_marca_n ->> 'avatar_url', ''), nullif(v_marca_n ->> 'logo_url', ''), avatar_url),
    cover_url = nullif(v_marca_n ->> 'cover_url', ''),
    address = coalesce(nullif(v_nue.address, ''), nullif(v_marca_n ->> 'address', '')),
    phone = nullif(v_marca_n ->> 'phone', ''),
    email = nullif(v_marca_n ->> 'email', ''),
    instagram = nullif(v_marca_n ->> 'instagram', ''),
    business_start_date = case when v_marca_n ->> 'business_start_date' ~ '^\d{4}-\d{2}-\d{2}' then left(v_marca_n ->> 'business_start_date', 10)::date else business_start_date end
  where id = p_business;
  update business_settings set schedule = v_biz, senas_config = coalesce(v_fila_n.senas_config, '{}'::jsonb) where business_id = p_business;
  insert into branch_settings (business_id, branch_id, schedule, senas_config) values (p_business, v_ant.id, v_a, v_cfg.senas_config::jsonb)
  on conflict (business_id, branch_id) do update set schedule = excluded.schedule, senas_config = excluded.senas_config, updated_at = now();
  update branch_settings set schedule = v_n, updated_at = now() where business_id = p_business and branch_id = v_nue.id;
  update branch_settings set schedule = public._config_objeto(schedule) || jsonb_build_object('_sucursalPrincipal', v_nue.id) where business_id = p_business;

  -- Las demás sucursales que mostraban el nombre o el logo del negocio por no tener propios los conservan.
  update branch_settings r set schedule = jsonb_set(r.schedule, '{_branding}', public._config_objeto(r.schedule -> '_branding')
      || case when nullif(btrim(r.schedule -> '_branding' ->> 'name'), '') is null and v_neg.name is distinct from b.name
              then jsonb_build_object('name', v_neg.name) else '{}'::jsonb end
      || case when coalesce(nullif(r.schedule -> '_branding' ->> 'avatar_url', ''), nullif(r.schedule -> '_branding' ->> 'logo_url', '')) is null
                   and v_neg.avatar_url is distinct from b.avatar_url
              then jsonb_build_object('avatar_url', coalesce(nullif(v_neg.avatar_url, ''), nullif(v_neg.logo_url, ''))) else '{}'::jsonb end)
    from businesses b
   where b.id = p_business and r.business_id = p_business and r.branch_id not in (v_ant.id, v_nue.id);

  update branches set is_principal = false where id = v_ant.id;
  update branches set is_principal = true where id = v_nue.id;
  return jsonb_build_object('ok', true, 'anterior', v_ant.id, 'nueva', v_nue.id);
end $$;
revoke all on function public.cambiar_sucursal_principal_v1(uuid, uuid) from public, anon;
grant execute on function public.cambiar_sucursal_principal_v1(uuid, uuid) to authenticated;

-- Si una app quedó abierta desde antes del cambio, lo que intente guardar se rechaza: tenía leída la configuración
-- de la otra sucursal. Solo actúa en negocios que cambiaron la principal alguna vez.
create or replace function public._config_principal_vigente()
 returns trigger language plpgsql set search_path to 'public' as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if old.schedule ->> '_sucursalPrincipal' is not null
     and new.schedule ->> '_sucursalPrincipal' is distinct from old.schedule ->> '_sucursalPrincipal' then
    raise exception 'Cambió la sucursal principal. Cerrá y volvé a abrir Clippr para seguir.' using errcode = 'P0001', hint = 'principal_cambiada';
  end if;
  return new;
end $$;
drop trigger if exists config_principal_vigente on public.business_settings;
create trigger config_principal_vigente before update of schedule on public.business_settings
  for each row execute function public._config_principal_vigente();
drop trigger if exists config_principal_vigente on public.branch_settings;
create trigger config_principal_vigente before update of schedule on public.branch_settings
  for each row execute function public._config_principal_vigente();

-- Números de la página pública de una sucursal (la principal sigue mostrando los del negocio).
create or replace function public.get_public_branch_stats_v1(p_business_id uuid, p_branch_id uuid)
 returns table (clients_attended bigint, services_completed bigint)
 language sql stable security definer set search_path to 'public' as $$
  select count(distinct a.client_id)::bigint, count(*)::bigint
    from appointments a
   where a.business_id = p_business_id and a.branch_id = p_branch_id and a.status in ('completed', 'charged')
$$;
revoke all on function public.get_public_branch_stats_v1(uuid, uuid) from public;
grant execute on function public.get_public_branch_stats_v1(uuid, uuid) to anon, authenticated;

notify pgrst, 'reload schema';

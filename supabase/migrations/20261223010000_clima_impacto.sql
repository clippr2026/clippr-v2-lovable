-- Clima: impacto en el negocio, demanda estimada y alertas.
--
-- · clima_franjas: una fila por sucursal y por hora de atención (respeta horario
--   semanal, horarios especiales, descansos y cierres) con el clima de esa hora
--   y lo que pasó en el negocio. Se recalcula cada noche; nunca usa pronósticos.
--   Cielo y lluvia salen del parte del aeropuerto (METAR, observado); la
--   intensidad sale del código del parte, no de milímetros, así una lluvia
--   acumulada de varias horas no se cuenta en cada hora. Sin parte, el dato
--   estimado de las estaciones queda marcado como estimado; sin nada, sin dato.
-- · clima_impacto_v1: estadísticas por condición y por temperatura contra lo
--   habitual (mismo día de la semana y misma hora en las semanas cercanas).
-- · clima_demanda_v1: demanda estimada de los próximos días con recomendaciones.
-- · clima_alertas: avisos de lluvia o tormenta en horario de atención con turnos
--   agendados; uno por sucursal y día, se repite solo si la franja cambia mucho.
-- · clima_config / clima_dias_excepcionales: alertas activas por sucursal y días
--   que no se comparan (jornadas excepcionales).
-- No hay consultas nuevas a proveedores ni uso de IA.

-- ───────────────────────── tablas ─────────────────────────
create table if not exists public.clima_franjas (
  branch_id uuid not null references public.branches(id) on delete cascade,
  business_id uuid not null,
  hora timestamptz not null,
  fecha date not null,
  dow smallint not null,
  hora_local smallint not null,
  minutos_abierto smallint not null,
  condicion text,
  condicion_calidad text not null,
  temp numeric(4,1),
  temp_calidad text not null,
  capacidad_min numeric not null default 0,
  agendado_min numeric not null default 0,
  realizado_min numeric not null default 0,
  turnos int not null default 0,
  servicios int not null default 0,
  cancelaciones int not null default 0,
  inasistencias int not null default 0,
  mismo_dia int not null default 0,
  facturacion numeric not null default 0,
  excluida text,
  calculado timestamptz not null default now(),
  primary key (branch_id, hora)
);
create index if not exists clima_franjas_negocio_fecha on public.clima_franjas (business_id, fecha);

create table if not exists public.clima_dias_excepcionales (
  branch_id uuid not null references public.branches(id) on delete cascade,
  fecha date not null,
  motivo text,
  creado timestamptz not null default now(),
  primary key (branch_id, fecha)
);

create table if not exists public.clima_config (
  branch_id uuid primary key references public.branches(id) on delete cascade,
  alertas boolean not null default true,
  actualizado timestamptz not null default now()
);

create table if not exists public.clima_alertas (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  business_id uuid not null,
  fecha date not null,
  ini smallint not null,
  fin smallint not null,
  tipo text not null,
  turnos int not null,
  texto text not null,
  creado timestamptz not null default now(),
  unique (branch_id, fecha)
);

alter table public.clima_franjas enable row level security;
alter table public.clima_dias_excepcionales enable row level security;
alter table public.clima_config enable row level security;
alter table public.clima_alertas enable row level security;
revoke all on public.clima_franjas, public.clima_dias_excepcionales, public.clima_config, public.clima_alertas from anon, authenticated;

-- ───────────────────────── ayudas ─────────────────────────
-- Configuración vigente de una sucursal: la principal usa la del negocio; una
-- secundaria, la del negocio con lo suyo encima (misma regla que la app).
create or replace function public._clima_cfg_sucursal(p_branch uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when coalesce(br.is_principal, false) or brs.schedule is null or brs.schedule = '{}'::jsonb
              then coalesce(bs.schedule, '{}'::jsonb)
              else coalesce(bs.schedule, '{}'::jsonb) || brs.schedule end
  from public.branches br
  left join public.business_settings bs on bs.business_id = br.business_id
  left join public.branch_settings brs on brs.branch_id = br.id
  where br.id = p_branch;
$$;

create or replace function public._clima_tz(p_business uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(bs.timezone, ''), nullif(b.timezone, ''), 'America/Argentina/Buenos_Aires')
  from public.businesses b left join public.business_settings bs on bs.business_id = b.id where b.id = p_business;
$$;

-- Permiso: propietario o administrador general, o integrante con ese permiso.
create or replace function public._clima_puede(p_business uuid, p_clave text)
returns boolean language sql stable security definer set search_path = public as $$
  select public._es_propietario_negocio(p_business) or public.clippr_mi_permiso(p_business, p_clave);
$$;
revoke all on function public._clima_puede(uuid, text) from public, anon;
grant execute on function public._clima_puede(uuid, text) to authenticated;

-- Clase de clima de Clippr para el análisis.
create or replace function public._clima_clase(c text)
returns text language sql immutable as $$
  select case c
    when 'despejado' then 'soleado'
    when 'parcial' then 'parcial'
    when 'nublado' then 'nublado'
    when 'niebla' then 'nublado'
    when 'llovizna' then 'lluvia_leve'
    when 'lluvia_leve' then 'lluvia_leve'
    when 'lluvia_moderada' then 'lluvia_moderada'
    when 'lluvia_intensa' then 'lluvia_fuerte'
    when 'tormenta' then 'tormenta'
    when 'nieve' then 'otra'
    else null end;
$$;

-- Horario del negocio en un día: apertura, cierre y descanso (minutos del día).
create or replace function public._clima_horario_negocio(cfg jsonb, dia date)
returns table (a int, b int, da int, db int) language plpgsql immutable as $$
declare
  j jsonb := coalesce(cfg -> '_specialDates' -> to_char(dia, 'YYYY-MM-DD'),
                      cfg -> (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from dia)::int + 1]);
begin
  if j is null or jsonb_typeof(j) <> 'object' or coalesce((j ->> 'enabled')::boolean, true) = false then return; end if;
  a := public._est_hhmm(j ->> 'start');
  b := public._est_hhmm(j ->> 'end');
  if a is null or b is null or b <= a then return; end if;
  da := public._est_hhmm(coalesce(j #>> '{breaks,0,start}', j ->> 'breakStart'));
  db := public._est_hhmm(coalesce(j #>> '{breaks,0,end}', j ->> 'breakEnd'));
  return next;
end $$;

-- Horario de un profesional en un día (misma regla que las estadísticas del equipo).
create or replace function public._clima_horario_pro(cfg jsonb, emp uuid, dia date)
returns table (a int, b int, da int, db int) language plpgsql immutable as $$
declare
  clave_dia text := (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from dia)::int + 1];
  k text := to_char(dia, 'YYYY-MM-DD');
  esp jsonb := cfg -> '_employeeSpecialDates' -> emp::text -> k;
  neg jsonb := coalesce(cfg -> '_specialDates' -> k, cfg -> clave_dia);
  pro jsonb := cfg -> '_employeeSchedules' -> emp::text -> clave_dia;
begin
  if esp is not null and jsonb_typeof(esp) = 'object' then
    if coalesce((esp ->> 'enabled')::boolean, true) = false then return; end if;
    a := public._est_hhmm(esp ->> 'start'); b := public._est_hhmm(esp ->> 'end');
    da := public._est_hhmm(esp ->> 'breakStart'); db := public._est_hhmm(esp ->> 'breakEnd');
  else
    if neg is null or coalesce((neg ->> 'enabled')::boolean, true) = false then return; end if;
    a := public._est_hhmm(neg ->> 'start'); b := public._est_hhmm(neg ->> 'end');
    if pro is null or jsonb_typeof(pro) <> 'object' then
      da := public._est_hhmm(coalesce(neg #>> '{breaks,0,start}', neg ->> 'breakStart'));
      db := public._est_hhmm(coalesce(neg #>> '{breaks,0,end}', neg ->> 'breakEnd'));
    else
      if coalesce((pro ->> 'enabled')::boolean, true) = false then return; end if;
      a := greatest(a, public._est_hhmm(pro ->> 'start')); b := least(b, public._est_hhmm(pro ->> 'end'));
      da := public._est_hhmm(pro ->> 'breakStart'); db := public._est_hhmm(pro ->> 'breakEnd');
    end if;
  end if;
  if a is null or b is null or b <= a then return; end if;
  return next;
end $$;

create or replace function public._clima_solape(a1 timestamptz, b1 timestamptz, a2 timestamptz, b2 timestamptz)
returns numeric language sql immutable as $$
  -- least/greatest ignoran los nulos: un intervalo incompleto (sin descanso) no se solapa.
  select case when a1 is null or b1 is null or a2 is null or b2 is null then 0
              else greatest(0, extract(epoch from (least(b1, b2) - greatest(a1, a2))) / 60.0)::numeric end;
$$;

-- Horas de atención de una sucursal entre dos fechas (sin días cerrados).
create or replace function public._clima_horas_atencion(p_branch uuid, p_desde date, p_hasta date)
returns table (fecha date, hora timestamptz, hora_local smallint, minutos_abierto smallint)
language sql stable security definer set search_path = public as $$
  with br as (select b.id, b.business_id, public._clima_tz(b.business_id) tz, public._clima_cfg_sucursal(b.id) cfg from public.branches b where b.id = p_branch),
  dias as (select d::date dia from generate_series(p_desde, p_hasta, interval '1 day') d),
  abiertos as (
    select d.dia, h.a, h.b, h.da, h.db, br.tz
    from dias d cross join br
    cross join lateral public._clima_horario_negocio(br.cfg, d.dia) h
    where not exists (
      select 1 from public.closures c
      where c.business_id = br.business_id and (c.branch_id = br.id or c.branch_id is null)
        and d.dia between c.start_date and coalesce(c.end_date, c.start_date))
  ),
  horas as (
    select x.dia, g.h,
      greatest(0, least(x.b, g.h * 60 + 60) - greatest(x.a, g.h * 60))
        - case when x.da is not null and x.db is not null and x.db > x.da
               then greatest(0, least(x.db, g.h * 60 + 60) - greatest(x.da, g.h * 60)) else 0 end as minutos,
      x.tz
    from abiertos x cross join lateral generate_series(x.a / 60, (x.b - 1) / 60) g(h)
  )
  select dia, (dia + make_interval(hours => h)) at time zone tz, h::smallint, minutos::smallint
  from horas where minutos > 0;
$$;

-- Capacidad (minutos de profesionales disponibles) por hora de atención.
-- Pasado: cuenta a quien fichó ese día o tuvo turnos; si ese día nadie fichó, a
-- quien tenía horario. Futuro (p_futuro): quien tiene horario. Se descuentan
-- descansos y horarios bloqueados.
create or replace function public._clima_capacidad(p_branch uuid, p_desde date, p_hasta date, p_futuro boolean default false)
returns table (hora timestamptz, capacidad_min numeric)
language sql stable security definer set search_path = public as $$
  with br as (select b.id, b.business_id, public._clima_tz(b.business_id) tz, public._clima_cfg_sucursal(b.id) cfg from public.branches b where b.id = p_branch),
  ha as (select * from public._clima_horas_atencion(p_branch, p_desde, p_hasta)),
  rango as (select (p_desde::timestamp at time zone (select tz from br)) t0, ((p_hasta + 1)::timestamp at time zone (select tz from br)) t1),
  turnos as (
    select a.employee_id, (a.starts_at at time zone (select tz from br))::date dia, a.starts_at, a.ends_at, a.status
    from public.appointments a, rango
    where a.branch_id = p_branch and a.starts_at >= rango.t0 and a.starts_at < rango.t1 and a.employee_id is not null
      and a.ends_at > a.starts_at
  ),
  fichajes as (
    select distinct w.employee_id, (w.clock_in_at at time zone (select tz from br))::date dia
    from public.work_sessions w, rango
    where w.branch_id = p_branch and w.clock_in_at >= rango.t0 and w.clock_in_at < rango.t1
  ),
  candidatos as (
    select distinct d.fecha dia, e.id emp
    from (select distinct fecha from ha) d
    join public.employees e on e.branch_id = p_branch and coalesce(e.is_active, true)
    union
    select distinct t.dia, t.employee_id from turnos t where t.status not in ('cancelled', 'blocked')
  ),
  presentes as (
    select c.* from candidatos c
    where p_futuro
       or exists (select 1 from fichajes f where f.dia = c.dia and f.employee_id = c.emp)
       or exists (select 1 from turnos t where t.dia = c.dia and t.employee_id = c.emp and t.status not in ('cancelled', 'blocked'))
       or not exists (select 1 from fichajes f where f.dia = c.dia)
  ),
  horario as (
    select p.dia, p.emp,
      (p.dia + make_interval(mins => h.a)) at time zone br.tz ta,
      (p.dia + make_interval(mins => h.b)) at time zone br.tz tb,
      case when h.da is not null and h.db is not null and h.db > h.da then (p.dia + make_interval(mins => h.da)) at time zone br.tz end tda,
      case when h.da is not null and h.db is not null and h.db > h.da then (p.dia + make_interval(mins => h.db)) at time zone br.tz end tdb
    from presentes p cross join br cross join lateral public._clima_horario_pro(br.cfg, p.emp, p.dia) h
  ),
  por_pro as (
    select ha.hora, x.emp,
      public._clima_solape(ha.hora, ha.hora + interval '1 hour', x.ta, x.tb)
        - coalesce(public._clima_solape(ha.hora, ha.hora + interval '1 hour', x.tda, x.tdb), 0)
        - coalesce((select sum(public._clima_solape(ha.hora, ha.hora + interval '1 hour', t.starts_at, t.ends_at))
                    from turnos t where t.employee_id = x.emp and t.status = 'blocked'
                      and t.starts_at < ha.hora + interval '1 hour' and t.ends_at > ha.hora), 0) as minutos
    from ha join horario x on x.dia = ha.fecha
  )
  select ha.hora, coalesce((select sum(greatest(0, least(60, p.minutos))) from por_pro p where p.hora = ha.hora), 0)
  from ha;
$$;

-- ───────────────────────── cálculo por franja ─────────────────────────
create or replace function public._clima_franjas_calcular(p_branch uuid, p_desde date, p_hasta date)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_biz uuid; v_ubic uuid; v_tz text; v_icao text; v_est text[]; n int;
begin
  select b.business_id, b.clima_ubicacion_id into v_biz, v_ubic from public.branches b where b.id = p_branch;
  if v_biz is null then return 0; end if;
  v_tz := public._clima_tz(v_biz);
  select u.metar_icao into v_icao from public.clima_ubicaciones u where u.id = v_ubic;
  select array_agg(e ->> 'id' order by ord) into v_est
  from public.clima_ubicaciones u, jsonb_array_elements(coalesce(u.estaciones, '[]'::jsonb)) with ordinality x(e, ord)
  where u.id = v_ubic;

  delete from public.clima_franjas where branch_id = p_branch and fecha between p_desde and p_hasta;

  insert into public.clima_franjas (branch_id, business_id, hora, fecha, dow, hora_local, minutos_abierto,
    condicion, condicion_calidad, temp, temp_calidad, capacidad_min, agendado_min, realizado_min, turnos,
    servicios, cancelaciones, inasistencias, mismo_dia, facturacion, excluida)
  with ha as (select * from public._clima_horas_atencion(p_branch, p_desde, p_hasta)),
  cap as (select * from public._clima_capacidad(p_branch, p_desde, p_hasta, false)),
  rango as (select (p_desde::timestamp at time zone v_tz) t0, ((p_hasta + 1)::timestamp at time zone v_tz) t1),
  turnos as (
    select a.id, a.starts_at, greatest(a.ends_at, a.starts_at + interval '1 minute') ends_at, a.status, a.created_at
    from public.appointments a, rango
    where a.branch_id = p_branch and a.starts_at >= rango.t0 - interval '12 hours' and a.starts_at < rango.t1
      and a.status <> 'blocked'
  ),
  pagos as (
    select p.amount, a.starts_at, greatest(a.ends_at, a.starts_at + interval '1 minute') ends_at
    from public.payments p join public.appointments a on a.id = p.appointment_id, rango
    where a.branch_id = p_branch and coalesce(p.status, '') not in ('anulado', 'pendiente')
      and a.starts_at >= rango.t0 - interval '12 hours' and a.starts_at < rango.t1
    union all
    select p.amount, t, t + interval '1 minute'
    from public.payments p, rango, lateral (select coalesce(p.charged_at, p.paid_at, p.created_at) t) x
    where p.appointment_id is null and p.branch_id = p_branch and coalesce(p.status, '') not in ('anulado', 'pendiente')
      and x.t >= rango.t0 and x.t < rango.t1
  ),
  met as (select m.hora, m.condicion from public.clima_metar m, rango where m.icao = v_icao and m.hora >= rango.t0 and m.hora < rango.t1),
  hist as (
    select h.hora,
      (array_agg(h.condicion order by array_position(v_est, h.estacion_id)) filter (where h.condicion is not null))[1] cond,
      (array_agg(h.condicion_fuente order by array_position(v_est, h.estacion_id)) filter (where h.condicion is not null))[1] cond_f,
      (array_agg(h.temp order by array_position(v_est, h.estacion_id)) filter (where h.temp is not null))[1] temp,
      (array_agg(h.temp_fuente order by array_position(v_est, h.estacion_id)) filter (where h.temp is not null))[1] temp_f
    from public.clima_historial h, rango
    where h.estacion_id = any(v_est) and h.hora >= rango.t0 and h.hora < rango.t1
    group by h.hora
  ),
  smn as (select date_trunc('hour', o.hora) hora, avg(o.temp) temp from public.clima_smn_obs_horas o, rango
          where o.ubicacion_id = v_ubic and o.hora >= rango.t0 and o.hora < rango.t1 group by 1)
  select p_branch, v_biz, ha.hora, ha.fecha, extract(dow from ha.fecha)::smallint, ha.hora_local, ha.minutos_abierto,
    case when met.condicion is not null then public._clima_clase(met.condicion) else public._clima_clase(hist.cond) end,
    case when met.condicion is not null then 'observado'
         when hist.cond is not null then case when public._clima_fuente_estimada(hist.cond_f) then 'estimado' else 'observado' end
         else 'sin_dato' end,
    coalesce(hist.temp, smn.temp),
    case when hist.temp is not null then case when public._clima_fuente_estimada(hist.temp_f) then 'estimado' else 'observado' end
         when smn.temp is not null then 'observado' else 'sin_dato' end,
    coalesce(cap.capacidad_min, 0),
    coalesce((select sum(public._clima_solape(ha.hora, ha.hora + interval '1 hour', t.starts_at, t.ends_at)) from turnos t
              where t.status not in ('cancelled') and t.starts_at < ha.hora + interval '1 hour' and t.ends_at > ha.hora), 0),
    coalesce((select sum(public._clima_solape(ha.hora, ha.hora + interval '1 hour', t.starts_at, t.ends_at)) from turnos t
              where t.status = 'charged' and t.starts_at < ha.hora + interval '1 hour' and t.ends_at > ha.hora), 0),
    (select count(*) from turnos t where t.status <> 'cancelled' and t.starts_at >= ha.hora and t.starts_at < ha.hora + interval '1 hour'),
    (select count(*) from turnos t where t.status = 'charged' and t.starts_at >= ha.hora and t.starts_at < ha.hora + interval '1 hour'),
    (select count(*) from turnos t where t.status = 'cancelled' and t.starts_at >= ha.hora and t.starts_at < ha.hora + interval '1 hour'),
    (select count(*) from turnos t where t.status = 'no_show' and t.starts_at >= ha.hora and t.starts_at < ha.hora + interval '1 hour'),
    (select count(*) from turnos t where t.starts_at >= ha.hora and t.starts_at < ha.hora + interval '1 hour'
       and (t.created_at at time zone v_tz)::date = ha.fecha),
    coalesce((select sum(pg.amount * public._clima_solape(ha.hora, ha.hora + interval '1 hour', pg.starts_at, pg.ends_at)
                     / greatest(1, extract(epoch from (pg.ends_at - pg.starts_at)) / 60.0))
              from pagos pg where pg.starts_at < ha.hora + interval '1 hour' and pg.ends_at > ha.hora), 0),
    case when exists (select 1 from public.clima_dias_excepcionales x where x.branch_id = p_branch and x.fecha = ha.fecha) then 'excepcional' end
  from ha
  left join cap on cap.hora = ha.hora
  left join met on met.hora = ha.hora
  left join hist on hist.hora = ha.hora
  left join smn on smn.hora = ha.hora;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._clima_franjas_calcular(uuid, date, date) from public, anon, authenticated;

-- Cada noche: carga inicial completa de cada sucursal nueva y, para las demás,
-- recalcula los últimos 10 días (turnos cobrados o cancelados después, partes que llegaron tarde).
create or replace function public.clima_franjas_actualizar_v1()
returns text language plpgsql security definer set search_path = public as $$
declare
  r record; v_desde date; v_hoy date; total int := 0;
begin
  for r in select b.id, b.business_id from public.branches b where b.clima_ubicacion_id is not null loop
    v_hoy := (now() at time zone public._clima_tz(r.business_id))::date;
    if exists (select 1 from public.clima_franjas f where f.branch_id = r.id) then
      v_desde := v_hoy - 10;
    else
      select least(coalesce(min((a.starts_at at time zone public._clima_tz(r.business_id))::date), v_hoy - 1), v_hoy - 1)
        into v_desde from public.appointments a where a.branch_id = r.id;
      v_desde := greatest(v_desde, v_hoy - 730);
    end if;
    total := total + public._clima_franjas_calcular(r.id, v_desde, v_hoy - 1);
  end loop;
  return format('%s franjas', total);
end $$;
revoke all on function public.clima_franjas_actualizar_v1() from public, anon, authenticated;

-- ───────────────────────── lectura: impacto ─────────────────────────
-- p_branch null: todas las sucursales del negocio a las que el usuario tiene acceso.
create or replace function public.clima_impacto_v1(p_business uuid, p_branch uuid, p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not public.user_is_business_member(p_business) or not public._clima_puede(p_business, 'asesor_ia') then return null; end if;
  if p_branch is not null and not public.user_can_access_branch(p_business, p_branch) then return null; end if;

  with base as (
    select f.* from public.clima_franjas f
    where f.business_id = p_business and f.fecha between p_desde and p_hasta and f.excluida is null
      and (p_branch is null and public.user_can_access_branch(p_business, f.branch_id) or f.branch_id = p_branch)
      and f.capacidad_min > 0
  ),
  -- Lo habitual para cada hora: mismo día de la semana y misma hora en las 4 semanas
  -- antes y después (sin contar ese día ni días excluidos).
  con_ref as (
    select b.*, r.ag, r.re, r.fac, r.serv, r.n
    from base b
    left join lateral (
      select avg(x.agendado_min / nullif(x.capacidad_min, 0)) ag, avg(x.realizado_min / nullif(x.capacidad_min, 0)) re,
             avg(x.facturacion * 60.0 / x.minutos_abierto) fac, avg(x.servicios::numeric) serv, count(*) n
      from public.clima_franjas x
      where x.branch_id = b.branch_id and x.dow = b.dow and x.hora_local = b.hora_local and x.excluida is null
        and x.capacidad_min > 0 and x.fecha <> b.fecha and x.fecha between b.fecha - 28 and b.fecha + 28
    ) r on true
  ),
  grupos as (
    select 'clima' eje, c.condicion clave, c.* from con_ref c where c.condicion_calidad = 'observado' and c.condicion is not null and c.condicion <> 'otra'
    union all
    select 'temp', case when c.temp < 15 then 'menos_15' when c.temp < 22 then '15_22' when c.temp < 28 then '22_28' else 'mas_28' end, c.*
    from con_ref c where c.temp is not null
  ),
  res as (
    select eje, clave,
      count(*) horas, count(distinct (branch_id, fecha)) dias,
      sum(agendado_min) / nullif(sum(capacidad_min), 0) ocup_agendada,
      sum(realizado_min) / nullif(sum(capacidad_min), 0) ocup_real,
      sum(servicios) servicios,
      sum(servicios)::numeric / count(*) servicios_hora,
      sum(cancelaciones) cancelaciones,
      sum(cancelaciones)::numeric / nullif(sum(turnos) + sum(cancelaciones), 0) tasa_cancelacion,
      sum(inasistencias) inasistencias,
      sum(inasistencias)::numeric / nullif(sum(turnos), 0) tasa_inasistencia,
      sum(mismo_dia) mismo_dia,
      sum(mismo_dia)::numeric / nullif(sum(turnos) + sum(cancelaciones), 0) tasa_mismo_dia,
      sum(facturacion) / nullif(sum(minutos_abierto) / 60.0, 0) facturacion_hora,
      -- Variación contra lo habitual (solo horas con referencia).
      sum(agendado_min) filter (where n >= 2) / nullif(sum(ag * capacidad_min) filter (where n >= 2), 0) - 1 var_ocupacion,
      sum(facturacion * 60.0 / minutos_abierto) filter (where n >= 2) / nullif(sum(fac) filter (where n >= 2), 0) - 1 var_facturacion,
      sum(servicios) filter (where n >= 2) / nullif(sum(serv) filter (where n >= 2), 0) - 1 var_servicios
    from grupos group by eje, clave
  )
  select jsonb_build_object(
    'grupos', coalesce((select jsonb_agg(jsonb_build_object(
        'eje', eje, 'clave', clave, 'horas', horas, 'dias', dias, 'suficiente', horas >= 12 and dias >= 3,
        'ocup_agendada', round(ocup_agendada, 4), 'ocup_real', round(ocup_real, 4),
        'servicios', servicios, 'servicios_hora', round(servicios_hora, 3),
        'cancelaciones', cancelaciones, 'tasa_cancelacion', round(tasa_cancelacion, 4),
        'inasistencias', inasistencias, 'tasa_inasistencia', round(tasa_inasistencia, 4),
        'mismo_dia', mismo_dia, 'tasa_mismo_dia', round(tasa_mismo_dia, 4),
        'facturacion_hora', round(facturacion_hora), 'var_ocupacion', round(var_ocupacion, 4),
        'var_facturacion', round(var_facturacion, 4), 'var_servicios', round(var_servicios, 4))) from res), '[]'::jsonb),
    'calidad', (select jsonb_build_object(
        'horas', count(*),
        'observadas', count(*) filter (where condicion_calidad = 'observado'),
        'estimadas', count(*) filter (where condicion_calidad = 'estimado'),
        'sin_dato', count(*) filter (where condicion_calidad = 'sin_dato'),
        'desde', min(fecha), 'hasta', max(fecha)) from base),
    'calculado', (select max(calculado) from base)
  ) into v;
  return v;
end $$;
revoke all on function public.clima_impacto_v1(uuid, uuid, date, date) from public, anon;
grant execute on function public.clima_impacto_v1(uuid, uuid, date, date) to authenticated;

-- ───────────────────────── demanda estimada ─────────────────────────
-- Cálculo interno (también lo usan las alertas): por hora de atención de los
-- próximos días, clima pronosticado, capacidad, minutos y turnos agendados y la
-- ocupación habitual de esa hora (el efecto del clima se aplica en clima_demanda_v1).
create or replace function public._clima_demanda(p_branch uuid, p_dias int)
returns table (fecha date, hora timestamptz, hora_local smallint, condicion text, capacidad numeric,
               agendado numeric, turnos int, esperada numeric, promedio numeric)
language sql stable security definer set search_path = public as $$
  with br as (select b.id, b.business_id, b.clima_ubicacion_id ubic, public._clima_tz(b.business_id) tz from public.branches b where b.id = p_branch),
  hoy as (select (now() at time zone (select tz from br))::date d),
  ha as (select h.* from public._clima_horas_atencion(p_branch, (select d from hoy), (select d from hoy) + greatest(1, least(p_dias, 10)) - 1) h
         where h.hora + interval '1 hour' > now()),
  cap as (select * from public._clima_capacidad(p_branch, (select d from hoy), (select d from hoy) + greatest(1, least(p_dias, 10)) - 1, true)),
  pron as (select p.hora, p.horas, p.condicion from public.clima_pronostico p where p.ubicacion_id = (select ubic from br) and p.hora + make_interval(hours => p.horas) > now()),
  hist as (select f.* from public.clima_franjas f where f.branch_id = p_branch and f.excluida is null and f.capacidad_min > 0
           and f.fecha >= (select d from hoy) - 56),
  global as (select sum(agendado_min) / nullif(sum(capacidad_min), 0) prom from hist)
  select ha.fecha, ha.hora, ha.hora_local,
    public._clima_clase((select p.condicion from pron p where p.hora <= ha.hora and p.hora + make_interval(hours => p.horas) > ha.hora order by p.horas, p.hora desc limit 1)),
    coalesce(cap.capacidad_min, 0),
    coalesce((select sum(public._clima_solape(ha.hora, ha.hora + interval '1 hour', a.starts_at, a.ends_at)) from public.appointments a
              where a.branch_id = p_branch and a.status not in ('cancelled', 'blocked') and a.starts_at < ha.hora + interval '1 hour' and a.ends_at > ha.hora), 0),
    (select count(*)::int from public.appointments a where a.branch_id = p_branch and a.status not in ('cancelled', 'blocked')
       and a.starts_at >= ha.hora and a.starts_at < ha.hora + interval '1 hour'),
    (select avg(h.agendado_min / nullif(h.capacidad_min, 0)) from hist h where h.dow = extract(dow from ha.fecha) and h.hora_local = ha.hora_local),
    (select prom from global)
  from ha left join cap on cap.hora = ha.hora;
$$;
revoke all on function public._clima_demanda(uuid, int) from public, anon, authenticated;

create or replace function public._clima_efecto(p_branch uuid)
returns table (condicion text, factor numeric, factor_cancel numeric)
language sql stable security definer set search_path = public as $$
  with tot as (
    select sum(cancelaciones)::numeric / nullif(sum(turnos) + sum(cancelaciones), 0) tasa
    from public.clima_franjas where branch_id = p_branch and excluida is null and capacidad_min > 0
  )
  select c.condicion,
    sum(c.agendado_min) / nullif(sum(r.ag * c.capacidad_min), 0),
    (sum(c.cancelaciones)::numeric / nullif(sum(c.turnos) + sum(c.cancelaciones), 0)) / nullif((select tasa from tot), 0)
  from public.clima_franjas c
  cross join lateral (
    select avg(x.agendado_min / nullif(x.capacidad_min, 0)) ag from public.clima_franjas x
    where x.branch_id = c.branch_id and x.dow = c.dow and x.hora_local = c.hora_local and x.excluida is null
      and x.capacidad_min > 0 and x.fecha <> c.fecha and x.fecha between c.fecha - 28 and c.fecha + 28) r
  where c.branch_id = p_branch and c.excluida is null and c.capacidad_min > 0 and c.condicion_calidad = 'observado'
    and c.condicion is not null and c.condicion <> 'otra'
  group by c.condicion
  having count(*) >= 12 and count(distinct c.fecha) >= 3;
$$;
revoke all on function public._clima_efecto(uuid) from public, anon, authenticated;

-- Demanda estimada de los próximos días, agrupada en franjas del mismo nivel.
create or replace function public.clima_demanda_v1(p_branch uuid, p_dias int default 7)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_biz uuid; v jsonb;
begin
  select b.business_id into v_biz from public.branches b where b.id = p_branch;
  if v_biz is null or not public.user_can_access_branch(v_biz, p_branch) or not public._clima_puede(v_biz, 'asesor_ia') then return null; end if;

  with d as (
    select x.*, e.factor ef, e.factor_cancel efc,
      x.esperada * coalesce(e.factor, 1) pred
    from public._clima_demanda(p_branch, p_dias) x left join public._clima_efecto(p_branch) e on e.condicion = x.condicion
    where x.capacidad > 0
  ),
  n as (
    select d.*,
      case when d.esperada is null or d.promedio is null or d.promedio = 0 then null
           when d.pred / d.promedio < 0.6 then 'muy_baja'
           when d.pred / d.promedio < 0.85 then 'baja'
           when d.pred / d.promedio < 1.15 then 'moderada'
           when d.pred / d.promedio < 1.4 then 'alta'
           else 'muy_alta' end nivel
    from d
  ),
  -- Franjas: horas seguidas del mismo día con el mismo nivel.
  g as (
    select n.*, n.hora_local - row_number() over (partition by n.fecha, n.nivel order by n.hora_local) grp from n
  ),
  fr as (
    select fecha, nivel, min(hora_local) ini, max(hora_local) + 1 fin,
      sum(capacidad) capacidad, sum(agendado) agendado, sum(turnos) turnos,
      array_remove(array_agg(distinct condicion), null) climas,
      bool_or(condicion in ('lluvia_leve', 'lluvia_moderada', 'lluvia_fuerte', 'tormenta')) lluvia,
      max(efc) filter (where condicion in ('lluvia_leve', 'lluvia_moderada', 'lluvia_fuerte', 'tormenta')) efc,
      bool_or(ef is not null) con_efecto
    from g group by fecha, nivel, grp
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'fecha', fecha, 'nivel', nivel, 'ini', ini, 'fin', fin, 'climas', to_jsonb(climas),
      'libres_min', round(greatest(0, capacidad - agendado)), 'turnos', turnos,
      'ocupacion', round(agendado / nullif(capacidad, 0), 3), 'con_efecto', con_efecto,
      'recomendacion',
        case
          when nivel is null then null
          when nivel in ('muy_baja', 'baja') and capacidad - agendado >= 60 then
            format('Quedan %s h libres: buen momento para una promoción o un recordatorio a clientes frecuentes.', round((capacidad - agendado) / 60.0))
          when lluvia and turnos > 0 and coalesce(efc, 0) >= 1.2 then
            'Con lluvia suelen aumentar las cancelaciones: conviene confirmar los turnos.'
          when nivel in ('alta', 'muy_alta') and capacidad - agendado < 60 then
            'Se espera mucha demanda y quedan pocos horarios: priorizá los turnos agendados.'
          else null end
    ) order by fecha, ini), '[]'::jsonb)
  into v from fr;
  return jsonb_build_object('franjas', v);
end $$;
revoke all on function public.clima_demanda_v1(uuid, int) from public, anon;
grant execute on function public.clima_demanda_v1(uuid, int) to authenticated;

-- ───────────────────────── alertas ─────────────────────────
-- Corre cada hora. Hoy (desde las 7) y mañana (desde las 18): si se espera
-- lluvia (no llovizna) o tormenta en horario de atención y hay turnos en esa
-- franja (3 o más con lluvia; 1 o más con tormenta), deja un aviso. Uno por día
-- y sucursal; se reemplaza solo si la franja se corre 2 horas o más o pasa a tormenta.
create or replace function public.clima_alertas_generar_v1()
returns text language plpgsql security definer set search_path = public as $$
declare
  r record; v_local timestamp; v_fecha date; x record; v_tipo text; v_texto text; n int := 0; prev record;
begin
  for r in
    select b.id, b.business_id, public._clima_tz(b.business_id) tz from public.branches b
    where b.clima_ubicacion_id is not null
      and coalesce((select c.alertas from public.clima_config c where c.branch_id = b.id), true)
  loop
    v_local := now() at time zone r.tz;
    foreach v_fecha in array array[v_local::date, v_local::date + 1] loop
      continue when v_fecha = v_local::date and extract(hour from v_local) < 7;
      continue when v_fecha > v_local::date and extract(hour from v_local) < 18;
      select min(d.hora_local) ini, max(d.hora_local) + 1 fin,
             bool_or(d.condicion = 'tormenta') tormenta,
             (select count(*) from public.appointments a where a.branch_id = r.id and a.status not in ('cancelled', 'blocked')
                and a.starts_at >= min(d.hora) and a.starts_at < max(d.hora) + interval '1 hour') turnos
        into x
      from public._clima_demanda(r.id, 2) d
      where d.fecha = v_fecha and d.condicion in ('lluvia_leve', 'lluvia_moderada', 'lluvia_fuerte', 'tormenta');
      continue when x.ini is null;
      continue when not ((x.tormenta and x.turnos >= 1) or x.turnos >= 3);
      v_tipo := case when x.tormenta then 'tormenta' else 'lluvia' end;
      v_texto := format('%sSe esperan %s entre las %s y las %s h. Tenés %s %s agendados durante esa franja.',
        case when v_fecha > v_local::date then 'Mañana: ' else '' end,
        case when x.tormenta then 'tormentas' else 'lluvias' end, x.ini, x.fin, x.turnos,
        case when x.turnos = 1 then 'turno' else 'turnos' end);
      select * into prev from public.clima_alertas a where a.branch_id = r.id and a.fecha = v_fecha;
      if prev.id is null then
        insert into public.clima_alertas (branch_id, business_id, fecha, ini, fin, tipo, turnos, texto)
        values (r.id, r.business_id, v_fecha, x.ini, x.fin, v_tipo, x.turnos, v_texto);
        n := n + 1;
      elsif abs(prev.ini - x.ini) >= 2 or abs(prev.fin - x.fin) >= 2 or (v_tipo = 'tormenta' and prev.tipo <> 'tormenta') then
        update public.clima_alertas set ini = x.ini, fin = x.fin, tipo = v_tipo, turnos = x.turnos, texto = v_texto, creado = now()
        where id = prev.id;
        n := n + 1;
      end if;
    end loop;
  end loop;
  delete from public.clima_alertas where fecha < current_date - 7;
  return format('%s alertas', n);
end $$;
revoke all on function public.clima_alertas_generar_v1() from public, anon, authenticated;

create or replace function public.clima_alertas_v1(p_business uuid, p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.user_is_business_member(p_business) or not public._clima_puede(p_business, 'agenda') then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'branch_id', a.branch_id, 'fecha', a.fecha, 'ini', a.ini, 'fin', a.fin,
                                        'tipo', a.tipo, 'turnos', a.turnos, 'texto', a.texto, 'creado', a.creado) order by a.creado desc)
    from public.clima_alertas a
    where a.business_id = p_business and (p_branch is null or a.branch_id = p_branch)
      and public.user_can_access_branch(p_business, a.branch_id)
      and a.fecha >= (now() at time zone public._clima_tz(p_business))::date
  ), '[]'::jsonb);
end $$;
revoke all on function public.clima_alertas_v1(uuid, uuid) from public, anon;
grant execute on function public.clima_alertas_v1(uuid, uuid) to authenticated;

-- ───────────────────────── configuración ─────────────────────────
create or replace function public.clima_config_v1(p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_biz uuid;
begin
  select b.business_id into v_biz from public.branches b where b.id = p_branch;
  if v_biz is null or not public.user_can_access_branch(v_biz, p_branch) or not public._clima_puede(v_biz, 'configuracion') then return null; end if;
  return jsonb_build_object(
    'alertas', coalesce((select c.alertas from public.clima_config c where c.branch_id = p_branch), true),
    'excepcionales', coalesce((select jsonb_agg(jsonb_build_object('fecha', x.fecha, 'motivo', x.motivo) order by x.fecha desc)
                               from public.clima_dias_excepcionales x where x.branch_id = p_branch), '[]'::jsonb));
end $$;
revoke all on function public.clima_config_v1(uuid) from public, anon;
grant execute on function public.clima_config_v1(uuid) to authenticated;

create or replace function public.clima_config_guardar_v1(p_branch uuid, p_alertas boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_biz uuid;
begin
  select b.business_id into v_biz from public.branches b where b.id = p_branch;
  if v_biz is null or not public.user_can_access_branch(v_biz, p_branch) or not public._clima_puede(v_biz, 'configuracion') then
    raise exception 'Sin permiso';
  end if;
  insert into public.clima_config (branch_id, alertas) values (p_branch, p_alertas)
  on conflict (branch_id) do update set alertas = excluded.alertas, actualizado = now();
  return p_alertas;
end $$;
revoke all on function public.clima_config_guardar_v1(uuid, boolean) from public, anon;
grant execute on function public.clima_config_guardar_v1(uuid, boolean) to authenticated;

-- Marca o quita un día excepcional (no se usa en las comparaciones).
create or replace function public.clima_dia_excepcional_v1(p_branch uuid, p_fecha date, p_motivo text, p_quitar boolean default false)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_biz uuid;
begin
  select b.business_id into v_biz from public.branches b where b.id = p_branch;
  if v_biz is null or not public.user_can_access_branch(v_biz, p_branch) or not public._clima_puede(v_biz, 'configuracion') then
    raise exception 'Sin permiso';
  end if;
  if p_quitar then
    delete from public.clima_dias_excepcionales where branch_id = p_branch and fecha = p_fecha;
    update public.clima_franjas set excluida = null where branch_id = p_branch and fecha = p_fecha and excluida = 'excepcional';
  else
    insert into public.clima_dias_excepcionales (branch_id, fecha, motivo) values (p_branch, p_fecha, nullif(trim(coalesce(p_motivo, '')), ''))
    on conflict (branch_id, fecha) do update set motivo = excluded.motivo;
    update public.clima_franjas set excluida = 'excepcional' where branch_id = p_branch and fecha = p_fecha;
  end if;
  return true;
end $$;
revoke all on function public.clima_dia_excepcional_v1(uuid, date, text, boolean) from public, anon;
grant execute on function public.clima_dia_excepcional_v1(uuid, date, text, boolean) to authenticated;

-- ───────────────────────── tareas programadas ─────────────────────────
select cron.unschedule(jobid) from cron.job where jobname in ('clima-franjas', 'clima-alertas');
select cron.schedule('clima-franjas', '15 6 * * *', $c$select public.clima_franjas_actualizar_v1()$c$);
select cron.schedule('clima-alertas', '25 * * * *', $c$select public.clima_alertas_generar_v1()$c$);

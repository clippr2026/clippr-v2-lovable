-- Fichaje: la sucursal principal usa los horarios del negocio (lo que muestra y guarda Equipo), nunca una copia
-- vieja en su propia configuración. Solo las secundarias pueden tener horarios propios — mismo criterio que
-- _reserva_fuera_de_horario. Corrige: Monserrat tomaba un horario del 2/10 (Pipo, jueves 08:00 en vez de 11:00).
-- No toca datos. Reversión: volver a la definición de 20261212030000_horarios_por_sucursal_servidor.sql.
create or replace function public.get_scheduled_professionals_for_date(p_business_id uuid, p_branch_id uuid, p_date date)
returns table(employee_id uuid, expected_start_at timestamptz)
language sql stable set search_path to 'public'
as $f$
  select
    e.id,
    (
      (p_date::text || ' ' || (d.day_cfg ->> 'start'))::timestamp
      at time zone 'America/Argentina/Buenos_Aires'
    )
  from public.employees e
  join public.business_settings bs on bs.business_id = e.business_id
  left join public.branches br on br.id = e.branch_id
  left join public.branch_settings brs on brs.branch_id = e.branch_id and not coalesce(br.is_principal, false)
  cross join lateral (
    select coalesce(brs.schedule -> '_employeeSchedules' -> e.id::text, bs.schedule -> '_employeeSchedules' -> e.id::text) ->
      (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from p_date)::int + 1] as day_cfg
  ) d
  where e.business_id = p_business_id
    and e.branch_id = p_branch_id
    and d.day_cfg is not null
    and (d.day_cfg ->> 'enabled') is distinct from 'false'
    and (d.day_cfg ->> 'start') is not null
    and (d.day_cfg ->> 'end') is not null
    and not public.es_ficha_de_administrador(e.business_id, e.id);
$f$;

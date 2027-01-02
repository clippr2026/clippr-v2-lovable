-- Reservas online y perfil público por separado (vale para todos los negocios, sucursales y profesionales).
--   employees.is_active               → trabaja en el negocio (Agenda, comisiones, estadísticas…). Como siempre.
--   employees.accepts_online_booking  → acepta reservas online (la columna ya existía, en «true» y sin uso).
--   employees.perfil_publico          → con las reservas apagadas, su perfil se sigue viendo (o no).
-- No cambia ningún dato: hoy todos quedan igual que antes.

alter table public.employees add column if not exists perfil_publico boolean not null default true;

-- Edad y nacionalidad arrancan ocultas en los perfiles NUEVOS. Los que ya existen conservan lo elegido.
alter table public.employees alter column mostrar_edad set default false;
alter table public.employees alter column mostrar_nacionalidad set default false;

-- Misma vista de siempre, con una columna más al final. Muestra a quien acepta reservas o conserva su perfil a la vista.
create or replace view public.public_booking_employees as
select id, business_id, full_name, avatar_url, is_active, branch_id,
  case when birth_date is null or not mostrar_edad then null::integer
       else date_part('year', age(current_date::timestamptz, birth_date::timestamptz))::integer end as age_years,
  case when mostrar_nacionalidad then nationality else null::text end as nationality,
  case when experience_since is null or not mostrar_experiencia then null::integer
       else date_part('year', age(current_date::timestamptz, experience_since::timestamptz))::integer end as experience_years,
  mostrar_resenas,
  coalesce(accepts_online_booking, true) as accepts_online_booking
from public.employees
where coalesce(is_active, true) and (coalesce(accepts_online_booking, true) or perfil_publico);

-- Se parte de la versión que está funcionando y se toca solo el renglón que decide. Si no es la esperada, no se cambia nada.
do $$
declare
  v_def text;
  v_antes text;
begin
  -- La reserva la sigue controlando el servidor: sin reservas online no se puede reservar aunque el perfil se vea.
  v_def := pg_get_functiondef('public.create_public_booking_public_v6(uuid,text,uuid,timestamptz,text,text,text,date,text,text,text,uuid,uuid)'::regprocedure);
  v_antes := 'and coalesce(e.is_active, true) = true';
  if (length(v_def) - length(replace(v_def, v_antes, ''))) <> length(v_antes) then raise exception 'create_public_booking_public_v6 no es la versión esperada'; end if;
  execute replace(v_def, v_antes, v_antes || E'\n      and e.accepts_online_booking');

  v_def := pg_get_functiondef('public.perfiles_de_reserva(uuid)'::regprocedure);
  v_antes := 'and coalesce(e.is_active, true)';
  if (length(v_def) - length(replace(v_def, v_antes, ''))) <> length(v_antes) then raise exception 'perfiles_de_reserva no es la versión esperada'; end if;
  execute replace(v_def, v_antes, v_antes || ' and (coalesce(e.accepts_online_booking, true) or e.perfil_publico)');
end $$;

notify pgrst, 'reload schema';

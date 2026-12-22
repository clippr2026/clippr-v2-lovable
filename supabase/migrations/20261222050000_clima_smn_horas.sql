-- Clima: la observación horaria del SMN queda guardada (48 h) para mostrar en
-- las horas ya pasadas de hoy lo que realmente se vio en la estación, en lugar
-- del pronóstico, hasta que llega el historial de Meteostat.

create table if not exists public.clima_smn_obs_horas (
  ubicacion_id uuid not null references public.clima_ubicaciones(id) on delete cascade,
  hora timestamptz not null, -- hora en punto de la observación
  estacion text not null,
  condicion text,
  texto text,
  temp numeric(4,1),
  sensacion numeric(4,1),
  humedad numeric(4,1),
  viento_kmh numeric(5,1),
  primary key (ubicacion_id, hora)
);
alter table public.clima_smn_obs_horas enable row level security;
revoke all on public.clima_smn_obs_horas from anon, authenticated;

create or replace function public._clima_smn_obs_a_horas()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.clima_smn_obs_horas (ubicacion_id, hora, estacion, condicion, texto, temp, sensacion, humedad, viento_kmh)
  values (new.ubicacion_id, date_trunc('hour', new.hora), new.estacion, new.condicion, new.texto, new.temp, new.sensacion, new.humedad, new.viento_kmh)
  on conflict (ubicacion_id, hora) do update set
    estacion = excluded.estacion, condicion = excluded.condicion, texto = excluded.texto, temp = excluded.temp,
    sensacion = excluded.sensacion, humedad = excluded.humedad, viento_kmh = excluded.viento_kmh;
  delete from public.clima_smn_obs_horas where ubicacion_id = new.ubicacion_id and hora < now() - interval '48 hours';
  return new;
end;
$$;

drop trigger if exists trg_clima_smn_obs_horas on public.clima_smn_obs;
create trigger trg_clima_smn_obs_horas
after insert or update on public.clima_smn_obs
for each row execute function public._clima_smn_obs_a_horas();

-- La observación vigente ya cuenta como la primera hora guardada.
insert into public.clima_smn_obs_horas (ubicacion_id, hora, estacion, condicion, texto, temp, sensacion, humedad, viento_kmh)
select ubicacion_id, date_trunc('hour', hora), estacion, condicion, texto, temp, sensacion, humedad, viento_kmh
from public.clima_smn_obs
on conflict do nothing;

create or replace function public.clima_smn_v1(p_branch uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  b record;
begin
  select br.business_id, br.clima_ubicacion_id into b from public.branches br where br.id = p_branch;
  if b.business_id is null or not public.user_is_business_member(b.business_id) or b.clima_ubicacion_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'ahora', (
      select to_jsonb(o) - 'ubicacion_id' from public.clima_smn_obs o
      where o.ubicacion_id = b.clima_ubicacion_id and o.hora > now() - interval '3 hours'
    ),
    'bloques', coalesce((
      select jsonb_agg(jsonb_build_object('hora', s.hora, 'punto', s.punto, 'temp', s.temp, 'precip_mm', s.precip_mm, 'actualizado', s.actualizado) order by s.hora)
      from public.clima_smn_pron s
      where s.ubicacion_id = b.clima_ubicacion_id and s.hora > now() - interval '1 day'
    ), '[]'::jsonb),
    'horas', coalesce((
      select jsonb_agg(to_jsonb(h) - 'ubicacion_id' order by h.hora)
      from public.clima_smn_obs_horas h
      where h.ubicacion_id = b.clima_ubicacion_id and h.hora > now() - interval '48 hours'
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.clima_smn_v1(uuid) from public, anon;
grant execute on function public.clima_smn_v1(uuid) to authenticated;

-- Clima: los partes METAR de las últimas 48 h se entregan junto con lo del SMN.
-- Solo cambia la función de lectura clima_smn_v1 (agrega la clave 'metar');
-- no hay tablas nuevas ni consultas nuevas a proveedores.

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
    ), '[]'::jsonb),
    -- Partes del aeropuerto más cercano (METAR) de las últimas 48 h: cielo y si
    -- hubo precipitación en cada hora. Sirven para las horas ya pasadas de hoy
    -- y para «Ahora» cuando la estación del SMN se atrasa.
    'metar', coalesce((
      select jsonb_agg(jsonb_build_object('hora', m.hora, 'condicion', m.condicion, 'lluvia', m.lluvia) order by m.hora)
      from public.clima_ubicaciones u
      join public.clima_metar m on m.icao = u.metar_icao
      where u.id = b.clima_ubicacion_id and m.hora > now() - interval '48 hours'
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.clima_smn_v1(uuid) from public, anon;
grant execute on function public.clima_smn_v1(uuid) to authenticated;

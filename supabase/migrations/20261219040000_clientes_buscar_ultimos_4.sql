-- Buscar cliente: devuelve también los últimos 4 números del teléfono (telefono_fin), para que quien no puede ver
-- el WhatsApp de los clientes (p. ej. un profesional desde Mi Panel) lo identifique como «Lucas ••••0131».
-- El teléfono completo sigue sin enviarse a quien no tiene acceso. Única diferencia con la versión anterior:
-- la columna nueva. Vale para todo negocio y sucursal.
drop function if exists public.clientes_buscar_v1(uuid, text, integer);

create function public.clientes_buscar_v1(p_business uuid, p_texto text, p_limite integer default 8)
 returns table(id uuid, full_name text, phone text, email text, birth_date date, telefono_fin text)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_acc text := public._clientes_acceso(p_business);
  v_s text := nullif(btrim(regexp_replace(coalesce(p_texto, ''), '[%_\\]', ' ', 'g')), '');
  v_clave text := public._clave_telefono(p_texto);
begin
  if v_acc is null or v_s is null then return; end if;
  return query
  with vis as (
    select c.id, c.full_name, c.phone, c.email, c.birth_date, true as propia
    from public.clients c
    where c.business_id = p_business and not coalesce(c.es_generico, false)
      and (c.full_name ilike '%' || v_s || '%'
           or (v_acc <> 'propios' and (c.phone ilike '%' || v_s || '%' or c.email ilike '%' || v_s || '%')))
      and c.id in (select public._clientes_ids(p_business, true))
    order by c.full_name
    limit greatest(coalesce(p_limite, 8), 1)
  ), tel as (
    select c.id, c.full_name, c.phone, null::text as email, null::date as birth_date, false as propia
    from public.clients c
    where length(v_clave) >= 6 and c.business_id = p_business and not coalesce(c.es_generico, false)
      and public._clave_telefono(c.phone) = v_clave
      and not exists (select 1 from vis where vis.id = c.id)
    limit 3
  )
  select x.id, x.full_name,
         case when v_acc = 'propios' then null else x.phone end,
         case when v_acc = 'propios' then null else x.email end,
         x.birth_date,
         case when length(regexp_replace(coalesce(x.phone, ''), '\D', '', 'g')) >= 4
              then right(regexp_replace(x.phone, '\D', '', 'g'), 4) end
  from (select * from tel union all select * from vis) x;
end $function$;

revoke all on function public.clientes_buscar_v1(uuid, text, integer) from public, anon;
grant execute on function public.clientes_buscar_v1(uuid, text, integer) to authenticated;

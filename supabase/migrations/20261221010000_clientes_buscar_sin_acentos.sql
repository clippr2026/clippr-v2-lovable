-- Buscador de clientes (Agenda, Nuevo turno, Caja): mismos permisos por rol que antes, mejor coincidencia.
--   · Sin acentos ni mayúsculas: «tomas» encuentra «Tomás».
--   · Por el comienzo de cualquier palabra: «tom» o «toma» encuentran «Tomás Tomasola»; con varias palabras,
--     cada una tiene que empezar alguna palabra del nombre («tom toma»).
--   · Por teléfono solo con los números: «11 55», «1155» o «11-55» encuentran «+54 9 11 5555-…».
--   · Orden: primero los que empiezan con lo escrito, después los que tienen una palabra que empieza así,
--     después teléfono/correo y por último los que lo contienen en el medio.
-- Solo lectura: no cambia datos, permisos ni el resto de la ficha.

create or replace function public._texto_busqueda(p text)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select lower(translate(coalesce(p, ''),
    'ÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇáàäâãéèëêíìïîóòöôõúùüûñç',
    'AAAAAEEEEIIIIOOOOOUUUUNCaaaaaeeeeiiiiooooouuuunc'))
$$;

create or replace function public.clientes_buscar_v1(p_business uuid, p_texto text, p_limite integer default 8)
returns table(id uuid, full_name text, phone text, email text, birth_date date, telefono_fin text)
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  v_acc text := public._clientes_acceso(p_business);
  v_s text := nullif(btrim(regexp_replace(coalesce(p_texto, ''), '[%_\\]', ' ', 'g')), '');
  v_clave text := public._clave_telefono(p_texto);
  v_norm text;
  v_palabras text[];
  v_dig text := regexp_replace(coalesce(p_texto, ''), '\D', '', 'g');
begin
  if v_acc is null or v_s is null then return; end if;
  v_norm := btrim(regexp_replace(public._texto_busqueda(v_s), '\s+', ' ', 'g'));
  v_palabras := string_to_array(v_norm, ' ');
  -- Teléfono: solo si lo escrito son números (con espacios, guiones, + o paréntesis) y hay al menos 3.
  if length(v_dig) < 3 or v_s !~ '^[0-9\s\-\+\(\)\.]+$' then v_dig := null; end if;

  return query
  with cand as (
    select c.id, c.full_name, c.phone, c.email, c.birth_date,
           ' ' || regexp_replace(public._texto_busqueda(c.full_name), '\s+', ' ', 'g') as nom
    from public.clients c
    where c.business_id = p_business and not coalesce(c.es_generico, false)
      and c.id in (select public._clientes_ids(p_business, true))
  ), vis as (
    select k.id, k.full_name, k.phone, k.email, k.birth_date, true as propia,
           case
             when k.nom like ' ' || v_norm || '%' then 1
             when (select bool_and(k.nom like '% ' || w || '%') from unnest(v_palabras) w) then 2
             when v_acc <> 'propios' and v_dig is not null
                  and regexp_replace(coalesce(k.phone, ''), '\D', '', 'g') like '%' || v_dig || '%' then 3
             when v_acc <> 'propios' and k.email ilike '%' || v_s || '%' then 3
             else 4
           end as rango
    from cand k
    where k.nom like '% ' || v_norm || '%'
       or (select bool_and(k.nom like '% ' || w || '%') from unnest(v_palabras) w)
       or k.nom like '%' || v_norm || '%'
       or (v_acc <> 'propios' and (
             (v_dig is not null and regexp_replace(coalesce(k.phone, ''), '\D', '', 'g') like '%' || v_dig || '%')
             or k.email ilike '%' || v_s || '%'))
    order by rango, k.full_name
    limit greatest(coalesce(p_limite, 8), 1)
  ), tel as (
    select c.id, c.full_name, c.phone, null::text as email, null::date as birth_date, false as propia, 0 as rango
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
  from (select * from tel union all select * from vis) x
  order by x.rango, x.full_name;
end $function$;

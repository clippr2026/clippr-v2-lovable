-- Enlaces cortos de profesionales: myclippr.com/<local>/<nombre>. Un nombre no cambia solo, y los anteriores siguen sirviendo.
begin;

create table if not exists public.clippr_enlaces (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  professional_id uuid not null references public.employees(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 30),
  principal boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, slug)
);
create unique index if not exists clippr_enlaces_principal on public.clippr_enlaces (professional_id) where principal;
alter table public.clippr_enlaces enable row level security;
revoke all on public.clippr_enlaces from anon, authenticated;
grant select on public.clippr_enlaces to authenticated;
grant select, insert, update, delete on public.clippr_enlaces to service_role;
drop policy if exists clippr_enlaces_ver on public.clippr_enlaces;
create policy clippr_enlaces_ver on public.clippr_enlaces for select to authenticated using (public.user_is_business_member(business_id));

create or replace function public.clippr_nombre_de_enlace(p_texto text)
returns text language sql immutable as $f$
  select trim(both '-' from left(regexp_replace(
    translate(lower(coalesce(p_texto, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'),
    '[^a-z0-9]+', '-', 'g'), 30))
$f$;

-- Nombre libre para una ficha: «ana», si está tomado «ana-perez», y después «ana-2», «ana-3»…
create or replace function public.clippr_asignar_enlace(p_professional uuid)
returns void language plpgsql security definer set search_path to 'public' as $f$
declare
  e record;
  base text;
  completo text;
  candidato text;
  n int := 1;
begin
  select id, business_id, full_name into e from public.employees where id = p_professional;
  if e.id is null or exists (select 1 from public.clippr_enlaces where professional_id = e.id) then return; end if;
  perform pg_advisory_xact_lock(hashtext('clippr_enlaces:' || e.business_id::text));
  base := public.clippr_nombre_de_enlace(split_part(trim(coalesce(e.full_name, '')), ' ', 1));
  completo := public.clippr_nombre_de_enlace(e.full_name);
  if char_length(base) < 2 then base := 'profesional'; completo := base; end if;
  candidato := base;
  if exists (select 1 from public.clippr_enlaces where business_id = e.business_id and slug = candidato)
     and char_length(completo) >= 2 and completo <> base then
    candidato := completo;
  end if;
  while exists (select 1 from public.clippr_enlaces where business_id = e.business_id and slug = candidato) loop
    n := n + 1;
    candidato := trim(both '-' from left(base, 26)) || '-' || n;
  end loop;
  insert into public.clippr_enlaces (business_id, professional_id, slug) values (e.business_id, e.id, candidato);
end
$f$;

-- Cada ficha nueva recibe su enlace. Nunca frena el alta.
create or replace function public.clippr_enlace_alta()
returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  begin
    perform public.clippr_asignar_enlace(new.id);
  exception when others then
    raise warning 'enlace de la ficha: %', sqlerrm;
  end;
  return null;
end
$f$;
drop trigger if exists trg_employees_enlace on public.employees;
create trigger trg_employees_enlace after insert on public.employees for each row execute function public.clippr_enlace_alta();

-- Fichas actuales, por antigüedad (quien está primero se queda con el nombre corto).
do $d$ declare r record; begin
  for r in select id from public.employees order by coalesce(is_active, true) desc, created_at, id loop
    perform public.clippr_asignar_enlace(r.id);
  end loop;
end $d$;

-- La página pública pide a quién corresponde un enlace. Solo devuelve identificadores que la reserva ya usa.
create or replace function public.resolver_enlace(p_negocio text, p_profesional text)
returns jsonb language sql stable security definer set search_path to 'public' as $f$
  select jsonb_build_object('profesional', e.id, 'sucursal', e.branch_id)
    from public.businesses b
    join public.clippr_enlaces l on l.business_id = b.id and l.slug = lower(trim(p_profesional))
    join public.employees e on e.id = l.professional_id and e.business_id = b.id
   where lower(b.slug) = lower(trim(p_negocio))
   limit 1
$f$;

-- Elegir el nombre: la propia persona o quien administra las fichas. El anterior queda como acceso alternativo.
create or replace function public.cambiar_enlace(p_professional uuid, p_slug text)
returns void language plpgsql security definer set search_path to 'public' as $f$
declare
  v_negocio uuid;
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_dueno uuid;
begin
  if auth.uid() is null then raise exception 'sin_permiso' using errcode = '42501'; end if;
  select business_id into v_negocio from public.employees where id = p_professional;
  if v_negocio is null or not (
       p_professional in (select public.clippr_fichas_de(auth.uid()))
       or public.clippr_puede_gestionar_fichas(v_negocio)) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) not between 2 and 30 then
    raise exception 'enlace_invalido';
  end if;
  perform pg_advisory_xact_lock(hashtext('clippr_enlaces:' || v_negocio::text));
  select professional_id into v_dueno from public.clippr_enlaces where business_id = v_negocio and slug = v_slug;
  if v_dueno is not null and v_dueno <> p_professional then raise exception 'enlace_ocupado'; end if;
  update public.clippr_enlaces set principal = false where professional_id = p_professional and principal;
  insert into public.clippr_enlaces (business_id, professional_id, slug, principal) values (v_negocio, p_professional, v_slug, true)
  on conflict (business_id, slug) do update set principal = true;
end
$f$;

revoke execute on function public.clippr_nombre_de_enlace(text), public.clippr_asignar_enlace(uuid), public.clippr_enlace_alta(),
  public.resolver_enlace(text, text), public.cambiar_enlace(uuid, text) from public, anon, authenticated;
grant execute on function public.resolver_enlace(text, text) to anon, authenticated;
grant execute on function public.cambiar_enlace(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Sucursales independientes, etapa 1 (base):
--  · cada sucursal tiene su propio enlace: myclippr.com/<negocio>/<sucursal> (branches.slug);
--  · una sucursal nueva arranca con su propia configuración vacía y la página en mantenimiento;
--  · Recoleta (ya creada) pasa a tener su configuración propia vacía, en mantenimiento;
--  · resolver_enlace reconoce el enlace de una sucursal antes que el de un profesional.
-- No toca turnos, cobros, clientes ni la configuración de Monserrat.

-- 1) Enlace de cada sucursal.
alter table public.branches add column if not exists slug text;

create or replace function public._slug_texto(p text)
returns text language sql immutable set search_path = public as $$
  select trim(both '-' from regexp_replace(
           lower(translate(coalesce(p, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun')),
           '[^a-z0-9]+', '-', 'g'))
$$;

-- Enlace libre para una sucursal del negocio: el nombre sin «sucursal», sin chocar con otra sucursal
-- ni con el enlace de un profesional del mismo negocio.
create or replace function public._slug_sucursal_libre(p_business uuid, p_nombre text, p_branch uuid)
returns text language plpgsql stable set search_path = public as $$
declare
  base text := nullif(public._slug_texto(regexp_replace(coalesce(p_nombre, ''), '^\s*sucursal\s+', '', 'i')), '');
  cand text;
  n int := 1;
begin
  base := coalesce(base, 'sucursal');
  cand := base;
  while exists (select 1 from public.branches where business_id = p_business and slug = cand and id is distinct from p_branch)
     or exists (select 1 from public.clippr_enlaces where business_id = p_business and slug = cand) loop
    n := n + 1;
    cand := base || '-' || n;
  end loop;
  return cand;
end $$;

update public.branches b set slug = public._slug_sucursal_libre(b.business_id, b.name, b.id) where b.slug is null;

alter table public.branches alter column slug set not null;
alter table public.branches drop constraint if exists branches_slug_formato;
alter table public.branches add constraint branches_slug_formato check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 60);
create unique index if not exists branches_business_slug_uq on public.branches (business_id, slug);

-- Antes de guardar: si no trae enlace se arma del nombre; nunca igual al de un profesional del negocio.
create or replace function public._sucursal_slug()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.slug is null or trim(new.slug) = '' then
    new.slug := public._slug_sucursal_libre(new.business_id, new.name, new.id);
  else
    new.slug := public._slug_texto(new.slug);
    if exists (select 1 from public.clippr_enlaces where business_id = new.business_id and slug = new.slug) then
      raise exception 'Ese enlace ya lo usa un profesional del negocio. Elegí otro.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists sucursal_slug on public.branches;
drop trigger if exists sucursal_slug_cambio on public.branches;
create trigger sucursal_slug before insert on public.branches
  for each row execute function public._sucursal_slug();
create trigger sucursal_slug_cambio before update of slug on public.branches
  for each row when (new.slug is distinct from old.slug) execute function public._sucursal_slug();

-- 2) Sucursal nueva: configuración propia vacía y página en mantenimiento (se prende al configurarla).
-- La principal que se crea al registrarse ya trae su propia fila desde la app.
create or replace function public._sucursal_config_vacia()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(new.is_principal, false) then
    insert into public.branch_settings (business_id, branch_id, schedule)
    values (new.business_id, new.id, jsonb_build_object('_publicSiteStatus', jsonb_build_object('maintenance', true)))
    on conflict (business_id, branch_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists sucursal_config_vacia on public.branches;
create trigger sucursal_config_vacia after insert on public.branches
  for each row execute function public._sucursal_config_vacia();

-- Sucursales ya creadas sin configuración propia (Recoleta): vacía y en mantenimiento.
insert into public.branch_settings (business_id, branch_id, schedule)
select b.business_id, b.id, jsonb_build_object('_publicSiteStatus', jsonb_build_object('maintenance', true))
  from public.branches b
 where not coalesce(b.is_principal, false)
   and not exists (select 1 from public.branch_settings s where s.branch_id = b.id)
on conflict (business_id, branch_id) do nothing;

-- 3) La vista pública de sucursales muestra el enlace y cuál es la principal.
create or replace view public.public_booking_branches as
 select br.id, br.business_id, br.name, br.address, br.slug, coalesce(br.is_principal, false) as is_principal
   from public.branches br
   join public.businesses b on b.id = br.business_id
  where coalesce(br.is_active, true) = true and coalesce(b.is_active, true) = true;

-- 4) myclippr.com/<negocio>/<x>: primero una sucursal, si no un profesional.
create or replace function public.resolver_enlace(p_negocio text, p_profesional text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(
    (select jsonb_build_object('profesional', null, 'sucursal', br.id)
       from public.businesses b
       join public.branches br on br.business_id = b.id and br.slug = lower(trim(p_profesional)) and coalesce(br.is_active, true)
      where lower(b.slug) = lower(trim(p_negocio))
      limit 1),
    (select jsonb_build_object('profesional', e.id, 'sucursal', e.branch_id)
       from public.businesses b
       join public.clippr_enlaces l on l.business_id = b.id and l.slug = lower(trim(p_profesional))
       join public.employees e on e.id = l.professional_id and e.business_id = b.id
      where lower(b.slug) = lower(trim(p_negocio))
      limit 1)
  )
$$;

-- 5) Y al revés: el enlace de un profesional nunca igual al de una sucursal del negocio.
--    Al crearse solo (profesional nuevo) se le suma un número; si alguien lo cambia a mano, se avisa.
create or replace function public._enlace_no_choca_sucursal()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  base text := new.slug;
  n int := 1;
begin
  if not exists (select 1 from public.branches where business_id = new.business_id and slug = new.slug) then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    raise exception 'Ese enlace ya lo usa una sucursal del negocio. Elegí otro.';
  end if;
  while exists (select 1 from public.branches where business_id = new.business_id and slug = new.slug)
     or exists (select 1 from public.clippr_enlaces where business_id = new.business_id and slug = new.slug) loop
    n := n + 1;
    new.slug := left(base, 26) || '-' || n;
  end loop;
  return new;
end $$;
drop trigger if exists enlace_no_choca_sucursal on public.clippr_enlaces;
create trigger enlace_no_choca_sucursal before insert or update of slug on public.clippr_enlaces
  for each row execute function public._enlace_no_choca_sucursal();

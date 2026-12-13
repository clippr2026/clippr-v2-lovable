-- Alta de un negocio nuevo, en el servidor y en una sola operación (para todos los negocios que se registren).
--
-- Problema: el alta se hacía desde la app en varios pasos sueltos y hoy no puede funcionar:
--   1. businesses.slug es obligatorio y único, y la app no lo enviaba → el alta se rechazaba;
--   2. la app pedía de vuelta el negocio recién creado, pero las reglas de lectura todavía no reconocen al dueño
--      dentro de la misma operación → «new row violates row-level security policy».
-- Resultado: un dueño nuevo entraba a Clippr sin negocio ni sucursal. Además, dos ingresos simultáneos (la app
-- resuelve la sesión dos veces al entrar) podían crear dos negocios.
--
-- Solución: crear_mi_negocio_v1 crea, para quien llama, el negocio con un enlace único, su configuración, el
-- perfil de dueño y la sucursal principal «Casa Central» (con su configuración), todo junto o nada. Es idempotente:
-- si la cuenta ya es dueña de un negocio devuelve ese. Respeta las mismas reglas que tenía la app: no crea negocio
-- para integrantes de un equipo (aunque su acceso esté dado de baja) ni para cuentas de profesional o embajador.
-- No cambia reglas de negocio, datos existentes ni permisos de otras tablas.

create or replace function public.crear_mi_negocio_v1(p_nombre text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(nullif(trim(coalesce(auth.email(), '')), ''));
  v_meta jsonb;
  v_tipo text;
  v_nombre text;
  v_base text;
  v_slug text;
  v_n int := 1;
  v_biz uuid;
  v_branch uuid;
begin
  if v_uid is null then
    raise exception 'Sesión no válida';
  end if;
  -- Un alta a la vez por cuenta: dos ingresos simultáneos no pueden crear dos negocios.
  perform pg_advisory_xact_lock(hashtextextended('crear_mi_negocio:' || v_uid::text, 0));

  select id into v_biz from businesses
   where owner_id = v_uid or (v_email is not null and lower(coalesce(owner_email, '')) = v_email)
   order by created_at limit 1;
  if v_biz is not null then
    return v_biz;
  end if;

  if exists (select 1 from team_members
              where auth_user_id = v_uid or (v_email is not null and lower(coalesce(email, '')) = v_email)) then
    raise exception 'Esta cuenta pertenece al equipo de un negocio';
  end if;

  select raw_user_meta_data into v_meta from auth.users where id = v_uid;
  v_tipo := coalesce(v_meta->>'account_type', '');
  if v_tipo in ('profesional', 'embajador') then
    raise exception 'Esta cuenta no es de un negocio';
  end if;

  v_nombre := coalesce(nullif(trim(p_nombre), ''), nullif(trim(v_meta->>'business_name'), ''),
                       split_part(coalesce(v_email, ''), '@', 1), 'Mi negocio');
  v_nombre := coalesce(nullif(v_nombre, ''), 'Mi negocio');

  v_base := coalesce(nullif(_slug_texto(v_nombre), ''), 'negocio');
  v_slug := v_base;
  while exists (select 1 from businesses where slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;

  insert into businesses (name, slug, owner_id, owner_email)
  values (v_nombre, v_slug, v_uid, v_email)
  returning id into v_biz;

  insert into business_settings (business_id) values (v_biz) on conflict (business_id) do nothing;

  insert into profiles (id, email, full_name, role, business_id)
  values (v_uid, v_email, coalesce(nullif(trim(v_meta->>'full_name'), ''), split_part(coalesce(v_email, ''), '@', 1)), 'owner', v_biz)
  on conflict (id) do update set business_id = excluded.business_id, role = 'owner', updated_at = now();

  insert into branches (business_id, name, is_active, is_principal)
  values (v_biz, 'Casa Central', true, true)
  returning id into v_branch;

  insert into branch_settings (business_id, branch_id, schedule)
  values (v_biz, v_branch, '{}'::jsonb)
  on conflict (business_id, branch_id) do nothing;

  return v_biz;
end $$;

revoke all on function public.crear_mi_negocio_v1(text) from public, anon;
grant execute on function public.crear_mi_negocio_v1(text) to authenticated;

-- Reversión: drop function public.crear_mi_negocio_v1(text);  (y volver a la versión anterior de use-auth.tsx)

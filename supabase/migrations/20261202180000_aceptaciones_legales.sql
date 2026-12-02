-- Registro de aceptación de los documentos legales (Términos y condiciones, Política de privacidad).
-- Cada fila guarda quién aceptó, qué documento, qué versión y cuándo. Se escribe solo desde la función de abajo
-- (con la sesión de la propia persona): nadie puede insertar, cambiar ni borrar filas directamente.

create table if not exists public.aceptaciones_legales (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  documento text not null check (documento in ('terminos', 'privacidad')),
  version text not null check (length(version) between 1 and 40),
  aceptado_en timestamptz not null default now(),
  origen text not null check (origen in ('registro', 'invitacion', 'reaceptacion'))
);
create index if not exists aceptaciones_legales_user_idx on public.aceptaciones_legales (user_id, documento, aceptado_en desc);

alter table public.aceptaciones_legales enable row level security;
revoke all on public.aceptaciones_legales from anon, authenticated;
grant select on public.aceptaciones_legales to authenticated;
drop policy if exists aceptaciones_legales_propias on public.aceptaciones_legales;
create policy aceptaciones_legales_propias on public.aceptaciones_legales for select to authenticated using (user_id = auth.uid());

create or replace function public.registrar_aceptacion_legal(p_terminos text, p_privacidad text, p_origen text default 'registro')
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'sin_sesion'; end if;
  if p_origen not in ('registro', 'invitacion', 'reaceptacion') then raise exception 'origen_invalido'; end if;
  if coalesce(length(p_terminos), 0) not between 1 and 40 or coalesce(length(p_privacidad), 0) not between 1 and 40 then raise exception 'version_invalida'; end if;
  -- Idempotente: no repite la misma versión ya aceptada.
  if not exists (select 1 from public.aceptaciones_legales where user_id = v_uid and documento = 'terminos' and version = p_terminos) then
    insert into public.aceptaciones_legales (user_id, documento, version, origen) values (v_uid, 'terminos', p_terminos, p_origen);
  end if;
  if not exists (select 1 from public.aceptaciones_legales where user_id = v_uid and documento = 'privacidad' and version = p_privacidad) then
    insert into public.aceptaciones_legales (user_id, documento, version, origen) values (v_uid, 'privacidad', p_privacidad, p_origen);
  end if;
end;
$$;
revoke all on function public.registrar_aceptacion_legal(text, text, text) from public, anon;
grant execute on function public.registrar_aceptacion_legal(text, text, text) to authenticated;

-- Última versión aceptada de cada documento por quien consulta.
create or replace function public.mi_aceptacion_legal()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'terminos', (select version from public.aceptaciones_legales where user_id = auth.uid() and documento = 'terminos' order by aceptado_en desc limit 1),
    'privacidad', (select version from public.aceptaciones_legales where user_id = auth.uid() and documento = 'privacidad' order by aceptado_en desc limit 1)
  )
$$;
revoke all on function public.mi_aceptacion_legal() from public, anon;
grant execute on function public.mi_aceptacion_legal() to authenticated;

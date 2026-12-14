-- Programa «Recomendá y ganá» · Etapa 1: Embajador Clippr.
-- Un único sistema de embajadores, con categorías y porcentajes configurables (Embajador común 10%, Influencer 20%).
-- Un perfil por cuenta de Clippr, independiente de negocios, sucursales, roles y permisos.
-- Código y enlace personales. Atribución del negocio completo, solo al registrarse. Prevención de autorreferidos.
-- Datos de cobro privados del titular. Historial de cada cambio comercial.
-- Todavía NO hay cobros, comisiones monetarias ni liquidaciones: los saldos se informan en cero.
-- Todas las tablas quedan cerradas: solo se accede por las funciones de abajo.

-- ── Configuración del programa (una sola fila) ────────────────────────────────
create table public.clippr_config_embajadores (
  id boolean primary key default true check (id),
  dias_vigencia_enlace int not null default 30 check (dias_vigencia_enlace between 1 and 365),
  dias_prueba int not null default 30 check (dias_prueba between 0 and 365),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
comment on table public.clippr_config_embajadores is
  'Recomendá y ganá: días que el enlace recuerda el código en el navegador y días de prueba con que se informa el estado de los recomendados (se unifica con la configuración comercial en la etapa 2).';
insert into public.clippr_config_embajadores (id) values (true);

-- ── Categorías (un único sistema; el porcentaje se edita desde el panel Clippr) ──
create table public.embajador_categorias (
  id text primary key check (id ~ '^[a-z_]{3,30}$'),
  nombre text not null,
  porcentaje numeric(5, 2) not null check (porcentaje >= 0 and porcentaje <= 100),
  solo_admin boolean not null default false,
  es_predeterminada boolean not null default false,
  orden int not null default 0,
  updated_at timestamptz not null default now()
);
create unique index embajador_categorias_una_predeterminada on public.embajador_categorias (es_predeterminada) where es_predeterminada;
comment on column public.embajador_categorias.solo_admin is 'Solo un administrador de Clippr puede asignar esta categoría (Influencer).';
insert into public.embajador_categorias (id, nombre, porcentaje, solo_admin, es_predeterminada, orden) values
  ('comun', 'Embajador común', 10, false, true, 1),
  ('influencer', 'Influencer', 20, true, false, 2);

-- ── Perfil de embajador: uno por cuenta ───────────────────────────────────────
create table public.embajadores (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete set null,
  codigo text not null unique check (codigo ~ '^[A-Z0-9]{3,8}-[A-Z0-9]{3}$'),
  nombre text not null,
  telefono text,
  categoria_id text not null references public.embajador_categorias (id),
  porcentaje_individual numeric(5, 2) check (porcentaje_individual is null or (porcentaje_individual >= 0 and porcentaje_individual <= 100)),
  estado text not null default 'activo' check (estado in ('activo', 'suspendido')),
  acepto_condiciones_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.embajadores is
  'Embajador Clippr: un perfil por cuenta (user_id único), independiente de negocios, roles y permisos. Conserva código, recomendados e historial aunque la persona cree un negocio o se sume a un equipo.';

-- Datos de cobro: privados. Solo el titular los carga y actualiza; el administrador los usará al liquidar (etapa 4).
create table public.embajador_datos_cobro (
  embajador_id uuid primary key references public.embajadores (id) on delete cascade,
  titular text not null,
  cbu_alias text not null,
  cuit text,
  updated_at timestamptz not null default now()
);

-- Atribución: el negocio completo (todas sus sucursales, actuales y futuras) queda con un embajador.
-- Se fija al registrarse el negocio y solo la corrige un administrador de Clippr. Se conserva si cancela y vuelve.
create table public.embajador_atribuciones (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  embajador_id uuid not null references public.embajadores (id),
  codigo text not null,
  origen text not null check (origen in ('registro', 'correccion')),
  -- El embajador se sumó después al equipo (o pasó a ser dueño) del negocio que recomendó: la atribución se conserva
  -- pero queda «pendiente» de revisión de Clippr; las comisiones de ese negocio se retienen hasta que se confirme.
  revision text check (revision in ('pendiente', 'confirmada')),
  revision_desde timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index embajador_atribuciones_embajador on public.embajador_atribuciones (embajador_id);

-- Historial comercial: cada acción queda registrada (sin datos bancarios).
create table public.embajador_historial (
  id bigserial primary key,
  creado_en timestamptz not null default now(),
  actor uuid,
  accion text not null,
  embajador_id uuid,
  business_id uuid,
  categoria_id text,
  antes jsonb,
  despues jsonb,
  motivo text
);
create index embajador_historial_fecha on public.embajador_historial (creado_en desc);

alter table public.clippr_config_embajadores enable row level security;
alter table public.embajador_categorias enable row level security;
alter table public.embajadores enable row level security;
alter table public.embajador_datos_cobro enable row level security;
alter table public.embajador_atribuciones enable row level security;
alter table public.embajador_historial enable row level security;
revoke all on public.clippr_config_embajadores, public.embajador_categorias, public.embajadores, public.embajador_datos_cobro,
  public.embajador_atribuciones, public.embajador_historial from public, anon, authenticated;
revoke all on sequence public.embajador_historial_id_seq from public, anon, authenticated;

-- ── Ayudas internas ───────────────────────────────────────────────────────────
create function public._embajador_porcentaje(p_id uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(e.porcentaje_individual, c.porcentaje)
    from embajadores e join embajador_categorias c on c.id = e.categoria_id
   where e.id = p_id
$$;

create function public._telefono_norm(p text)
returns text language sql immutable as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 10), '')
$$;

create function public._embajador_nuevo_codigo(p_nombre text)
returns text language plpgsql volatile set search_path = public as $$
declare
  v_pre text;
  v_cod text;
  v_alf constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_con constant text[] := array['á','à','ä','â','é','è','ë','ê','í','ì','ï','î','ó','ò','ö','ô','ú','ù','ü','û','ñ','ç',
                                 'Á','À','Ä','Â','É','È','Ë','Ê','Í','Ì','Ï','Î','Ó','Ò','Ö','Ô','Ú','Ù','Ü','Û','Ñ','Ç'];
  v_sin constant text[] := array['a','a','a','a','e','e','e','e','i','i','i','i','o','o','o','o','u','u','u','u','n','c',
                                 'a','a','a','a','e','e','e','e','i','i','i','i','o','o','o','o','u','u','u','u','n','c'];
begin
  -- Primer nombre sin tildes (replace por texto completo: funciona igual con cualquier codificación de la base).
  v_pre := split_part(trim(coalesce(p_nombre, '')), ' ', 1);
  for i in 1..array_length(v_con, 1) loop
    v_pre := replace(v_pre, v_con[i], v_sin[i]);
  end loop;
  v_pre := upper(regexp_replace(lower(v_pre), '[^a-z0-9]', '', 'g'));
  v_pre := left(coalesce(nullif(v_pre, ''), 'CLIPPR'), 8);
  if length(v_pre) < 3 then v_pre := rpad(v_pre, 3, 'X'); end if;
  loop
    v_cod := v_pre || '-';
    for i in 1..3 loop
      v_cod := v_cod || substr(v_alf, 1 + floor(random() * length(v_alf))::int, 1);
    end loop;
    exit when not exists (select 1 from embajadores where codigo = v_cod);
  end loop;
  return v_cod;
end $$;

-- Motivo por el que un embajador NO puede quedar con un negocio (autorreferido). Null = se puede.
create function public._embajador_autorreferido(p_embajador uuid, p_business uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  e embajadores;
  b businesses;
  v_mail text;
  v_tel text;
begin
  select * into e from embajadores where id = p_embajador;
  select * into b from businesses where id = p_business;
  if e.id is null or b.id is null then return 'no_existe'; end if;
  if e.user_id is not null and e.user_id = b.owner_id then return 'es_el_dueno'; end if;
  select lower(email) into v_mail from auth.users where id = e.user_id;
  if v_mail is not null and v_mail = lower(coalesce(b.owner_email, '')) then return 'mismo_correo'; end if;
  if e.user_id is not null and exists (
       select 1 from team_members tm where tm.business_id = b.id
          and (tm.auth_user_id = e.user_id or (v_mail is not null and lower(coalesce(tm.email, '')) = v_mail))) then
    return 'integra_el_equipo';
  end if;
  v_tel := _telefono_norm(e.telefono);
  if v_tel is not null and (
       v_tel = _telefono_norm(b.phone)
    or exists (select 1 from profiles p where p.id = b.owner_id and _telefono_norm(p.phone) = v_tel)
    or exists (select 1 from auth.users u where u.id = b.owner_id and _telefono_norm(u.phone) = v_tel)) then
    return 'mismo_telefono';
  end if;
  return null;
end $$;

-- ── Sumarse al programa (registro público, Configuración o Mi Panel: siempre esta misma función) ──
create function public.embajador_unirme_v1(p_acepto boolean, p_nombre text default null, p_telefono text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_nombre text;
  v_meta jsonb;
  v_cat text;
begin
  if v_uid is null then raise exception 'Sesión no válida'; end if;
  perform pg_advisory_xact_lock(hashtextextended('embajador_unirme:' || v_uid::text, 0));
  select id into v_id from embajadores where user_id = v_uid;
  if v_id is not null then
    return jsonb_build_object('id', v_id, 'nuevo', false);
  end if;
  if not coalesce(p_acepto, false) then raise exception 'Para sumarte aceptá las Condiciones del programa'; end if;
  select raw_user_meta_data into v_meta from auth.users where id = v_uid;
  v_nombre := left(coalesce(nullif(trim(p_nombre), ''), nullif(trim(v_meta->>'full_name'), ''),
                            (select nullif(trim(full_name), '') from profiles where id = v_uid),
                            split_part(coalesce(auth.email(), ''), '@', 1), 'Embajador'), 80);
  select id into v_cat from embajador_categorias where es_predeterminada;
  insert into embajadores (user_id, codigo, nombre, telefono, categoria_id, acepto_condiciones_at)
  values (v_uid, _embajador_nuevo_codigo(v_nombre), v_nombre, nullif(left(trim(coalesce(p_telefono, '')), 30), ''), v_cat, now())
  returning id into v_id;
  insert into embajador_historial (actor, accion, embajador_id, categoria_id, despues)
  values (v_uid, 'alta', v_id, v_cat, jsonb_build_object('categoria', v_cat));
  return jsonb_build_object('id', v_id, 'nuevo', true);
end $$;

-- ── Panel del embajador: solo datos propios y, de cada recomendado, lo mínimo (nunca datos del negocio) ──
create function public.embajador_mi_panel_v1()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  e embajadores;
  c embajador_categorias;
  cfg clippr_config_embajadores;
  d embajador_datos_cobro;
  v_cuenta text;
begin
  if auth.uid() is null then raise exception 'Sesión no válida'; end if;
  select * into e from embajadores where user_id = auth.uid();
  if e.id is null then return null; end if;
  select * into c from embajador_categorias where id = e.categoria_id;
  select * into cfg from clippr_config_embajadores limit 1;
  select * into d from embajador_datos_cobro where embajador_id = e.id;
  v_cuenta := case when d.cbu_alias is null then null
                   when d.cbu_alias ~ '^\d{22}$' then 'CBU terminado en ' || right(d.cbu_alias, 4)
                   else 'Alias ' || left(d.cbu_alias, 2) || repeat('•', greatest(length(d.cbu_alias) - 4, 2)) || right(d.cbu_alias, 2) end;
  return jsonb_build_object(
    'codigo', e.codigo,
    'nombre', e.nombre,
    'telefono', e.telefono,
    'estado', e.estado,
    'categoria', jsonb_build_object('id', c.id, 'nombre', c.nombre),
    'porcentaje', coalesce(e.porcentaje_individual, c.porcentaje),
    'porcentaje_individual', e.porcentaje_individual is not null,
    'desde', e.created_at,
    'saldos', jsonb_build_object('pendiente', 0, 'disponible', 0, 'liquidado', 0),
    'datos_cobro', case when d.embajador_id is null then null
                        else jsonb_build_object('titular', d.titular, 'cuenta', v_cuenta, 'cuit_cargado', d.cuit is not null, 'actualizado', d.updated_at) end,
    'recomendados', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nombre', b.name,
               'sucursales', (select count(*) from branches br where br.business_id = b.id and coalesce(br.is_active, true)),
               'registrado', b.created_at,
               'estado', case when b.created_at > now() - make_interval(days => cfg.dias_prueba) then 'en_prueba' else 'sin_suscripcion' end,
               'prueba_hasta', b.created_at + make_interval(days => cfg.dias_prueba),
               'en_revision', a.revision = 'pendiente')
             order by a.created_at desc)
        from embajador_atribuciones a join businesses b on b.id = a.business_id
       where a.embajador_id = e.id), '[]'::jsonb)
  );
end $$;

-- Datos de cobro: el titular los reemplaza; nunca se devuelven completos a la pantalla.
create function public.embajador_guardar_datos_cobro_v1(p_titular text, p_cbu_alias text, p_cuit text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_cuenta text := lower(regexp_replace(trim(coalesce(p_cbu_alias, '')), '\s', '', 'g'));
  v_cuit text := nullif(regexp_replace(coalesce(p_cuit, ''), '\D', '', 'g'), '');
begin
  select id into v_id from embajadores where user_id = auth.uid();
  if v_id is null then raise exception 'No sos Embajador Clippr'; end if;
  if length(trim(coalesce(p_titular, ''))) < 3 then raise exception 'Ingresá el nombre del titular de la cuenta'; end if;
  if not (v_cuenta ~ '^\d{22}$' or v_cuenta ~ '^[a-z0-9.\-]{6,20}$') then
    raise exception 'Ingresá un CBU/CVU de 22 números o un alias válido';
  end if;
  if v_cuit is not null and v_cuit !~ '^\d{11}$' then raise exception 'El CUIT/CUIL tiene 11 números'; end if;
  insert into embajador_datos_cobro (embajador_id, titular, cbu_alias, cuit, updated_at)
  values (v_id, left(trim(p_titular), 80), v_cuenta, v_cuit, now())
  on conflict (embajador_id) do update set titular = excluded.titular, cbu_alias = excluded.cbu_alias, cuit = excluded.cuit, updated_at = now();
  insert into embajador_historial (actor, accion, embajador_id) values (auth.uid(), 'datos_cobro_actualizados', v_id);
end $$;

-- Para la pantalla de registro: quién recomendó (solo el primer nombre) si el código existe y está activo.
create function public.embajador_codigo_info_v1(p_codigo text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(
    (select jsonb_build_object('valido', true, 'codigo', e.codigo, 'nombre', split_part(e.nombre, ' ', 1),
                               'dias_vigencia', (select dias_vigencia_enlace from clippr_config_embajadores limit 1))
       from embajadores e where e.codigo = upper(trim(coalesce(p_codigo, ''))) and e.estado = 'activo'),
    jsonb_build_object('valido', false))
$$;

-- ── Atribución al registrarse un negocio (cualquier vía de alta) ──────────────
-- El código viaja en los datos del registro de la cuenta (codigo_embajador). Nunca frena el alta del negocio.
create function public._embajador_atribuir_negocio()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_codigo text;
  e embajadores;
  v_motivo text;
begin
  begin
    select upper(trim(raw_user_meta_data->>'codigo_embajador')) into v_codigo from auth.users where id = new.owner_id;
    if coalesce(v_codigo, '') = '' then return new; end if;
    select * into e from embajadores where codigo = v_codigo;
    if e.id is null or e.estado <> 'activo' then
      insert into embajador_historial (actor, accion, business_id, despues, motivo)
      values (new.owner_id, 'atribucion_rechazada', new.id, jsonb_build_object('codigo', v_codigo), 'codigo_inexistente_o_suspendido');
      return new;
    end if;
    v_motivo := _embajador_autorreferido(e.id, new.id);
    if v_motivo is not null then
      insert into embajador_historial (actor, accion, embajador_id, business_id, despues, motivo)
      values (new.owner_id, 'atribucion_rechazada', e.id, new.id, jsonb_build_object('codigo', v_codigo), v_motivo);
      return new;
    end if;
    insert into embajador_atribuciones (business_id, embajador_id, codigo, origen)
    values (new.id, e.id, e.codigo, 'registro')
    on conflict (business_id) do nothing;
    insert into embajador_historial (actor, accion, embajador_id, business_id, despues)
    values (new.owner_id, 'atribucion', e.id, new.id, jsonb_build_object('codigo', e.codigo, 'origen', 'registro'));
  exception when others then
    raise warning 'embajador: no se pudo atribuir el negocio %: %', new.id, sqlerrm;
  end;
  return new;
end $$;

create trigger embajador_atribuir_negocio
after insert on public.businesses
for each row execute function public._embajador_atribuir_negocio();

-- ── Panel Clippr (solo administradores de la plataforma) ──────────────────────
create function public.admin_embajadores_v1()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  return jsonb_build_object(
    'config', (select to_jsonb(c) - 'id' from clippr_config_embajadores c limit 1),
    'categorias', coalesce((select jsonb_agg(to_jsonb(c) order by c.orden) from embajador_categorias c), '[]'::jsonb),
    'embajadores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'nombre', e.nombre, 'email', u.email, 'telefono', e.telefono, 'codigo', e.codigo,
               'categoria_id', e.categoria_id, 'porcentaje_individual', e.porcentaje_individual,
               'porcentaje', coalesce(e.porcentaje_individual, c.porcentaje), 'estado', e.estado, 'desde', e.created_at,
               'tiene_negocio', exists (select 1 from businesses b where b.owner_id = e.user_id)
                                or exists (select 1 from team_members tm where tm.auth_user_id = e.user_id),
               'recomendados', (select count(*) from embajador_atribuciones a where a.embajador_id = e.id),
               'datos_cobro', exists (select 1 from embajador_datos_cobro d where d.embajador_id = e.id))
             order by e.created_at desc)
        from embajadores e join embajador_categorias c on c.id = e.categoria_id
        left join auth.users u on u.id = e.user_id), '[]'::jsonb),
    'negocios', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'nombre', b.name, 'registrado', b.created_at,
               'embajador_id', a.embajador_id, 'codigo', a.codigo, 'origen', a.origen, 'revision', a.revision,
               'revision_desde', a.revision_desde) order by b.created_at desc)
        from businesses b left join embajador_atribuciones a on a.business_id = b.id), '[]'::jsonb)
  );
end $$;

create function public.admin_embajador_actualizar_v1(p_embajador uuid, p_categoria text, p_porcentaje_individual numeric, p_estado text, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare
  e embajadores;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribí el motivo del cambio'; end if;
  select * into e from embajadores where id = p_embajador for update;
  if e.id is null then raise exception 'El embajador no existe'; end if;
  if not exists (select 1 from embajador_categorias where id = p_categoria) then raise exception 'La categoría no existe'; end if;
  if p_estado not in ('activo', 'suspendido') then raise exception 'Estado no válido'; end if;
  if p_porcentaje_individual is not null and (p_porcentaje_individual < 0 or p_porcentaje_individual > 100) then
    raise exception 'El porcentaje va de 0 a 100';
  end if;
  update embajadores set categoria_id = p_categoria, porcentaje_individual = p_porcentaje_individual, estado = p_estado, updated_at = now()
   where id = e.id;
  insert into embajador_historial (actor, accion, embajador_id, categoria_id, antes, despues, motivo)
  values (auth.uid(), 'embajador_actualizado', e.id, p_categoria,
          jsonb_build_object('categoria', e.categoria_id, 'porcentaje_individual', e.porcentaje_individual, 'estado', e.estado),
          jsonb_build_object('categoria', p_categoria, 'porcentaje_individual', p_porcentaje_individual, 'estado', p_estado),
          trim(p_motivo));
end $$;

create function public.admin_categoria_porcentaje_v1(p_categoria text, p_porcentaje numeric, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_antes numeric;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribí el motivo del cambio'; end if;
  if p_porcentaje is null or p_porcentaje < 0 or p_porcentaje > 100 then raise exception 'El porcentaje va de 0 a 100'; end if;
  select porcentaje into v_antes from embajador_categorias where id = p_categoria for update;
  if not found then raise exception 'La categoría no existe'; end if;
  update embajador_categorias set porcentaje = p_porcentaje, updated_at = now() where id = p_categoria;
  insert into embajador_historial (actor, accion, categoria_id, antes, despues, motivo)
  values (auth.uid(), 'porcentaje_categoria', p_categoria, jsonb_build_object('porcentaje', v_antes), jsonb_build_object('porcentaje', p_porcentaje), trim(p_motivo));
end $$;

create function public.admin_config_embajadores_v1(p_dias_vigencia_enlace int, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_antes int;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribí el motivo del cambio'; end if;
  if p_dias_vigencia_enlace is null or p_dias_vigencia_enlace < 1 or p_dias_vigencia_enlace > 365 then raise exception 'Entre 1 y 365 días'; end if;
  select dias_vigencia_enlace into v_antes from clippr_config_embajadores for update;
  update clippr_config_embajadores set dias_vigencia_enlace = p_dias_vigencia_enlace, updated_at = now(), updated_by = auth.uid();
  insert into embajador_historial (actor, accion, antes, despues, motivo)
  values (auth.uid(), 'configuracion', jsonb_build_object('dias_vigencia_enlace', v_antes), jsonb_build_object('dias_vigencia_enlace', p_dias_vigencia_enlace), trim(p_motivo));
end $$;

-- Corregir (o quitar) la atribución de un negocio. Respeta la prevención de autorreferidos.
create function public.admin_atribucion_corregir_v1(p_business uuid, p_embajador uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare
  a embajador_atribuciones;
  e embajadores;
  v_motivo text;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribí el motivo del cambio'; end if;
  if not exists (select 1 from businesses where id = p_business) then raise exception 'El negocio no existe'; end if;
  select * into a from embajador_atribuciones where business_id = p_business for update;
  if p_embajador is null then
    delete from embajador_atribuciones where business_id = p_business;
  else
    select * into e from embajadores where id = p_embajador;
    if e.id is null then raise exception 'El embajador no existe'; end if;
    v_motivo := _embajador_autorreferido(e.id, p_business);
    if v_motivo is not null then raise exception 'No se puede: autorreferido (%)', v_motivo; end if;
    insert into embajador_atribuciones (business_id, embajador_id, codigo, origen)
    values (p_business, e.id, e.codigo, 'correccion')
    on conflict (business_id) do update set embajador_id = excluded.embajador_id, codigo = excluded.codigo, origen = 'correccion',
      revision = null, revision_desde = null, updated_at = now();
  end if;
  insert into embajador_historial (actor, accion, embajador_id, business_id, antes, despues, motivo)
  values (auth.uid(), 'atribucion_corregida', p_embajador, p_business,
          case when a.business_id is null then null else jsonb_build_object('embajador_id', a.embajador_id, 'codigo', a.codigo) end,
          case when p_embajador is null then null else jsonb_build_object('embajador_id', e.id, 'codigo', e.codigo) end,
          trim(p_motivo));
end $$;

create function public.admin_embajador_historial_v1(p_limite int default 200)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  return coalesce((
    select jsonb_agg(x order by x.creado_en desc) from (
      select h.id, h.creado_en, h.accion, h.antes, h.despues, h.motivo, h.categoria_id,
             e.nombre as embajador, e.codigo, b.name as negocio,
             coalesce(pa.full_name, ua.email) as actor
        from embajador_historial h
        left join embajadores e on e.id = h.embajador_id
        left join businesses b on b.id = h.business_id
        left join auth.users ua on ua.id = h.actor
        left join profiles pa on pa.id = h.actor
       order by h.creado_en desc
       limit least(greatest(coalesce(p_limite, 200), 1), 1000)) x), '[]'::jsonb);
end $$;

-- ── Un embajador independiente puede crear su propio negocio (con su nombre, a pedido expreso) ──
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
  -- El embajador crea su negocio solo cuando lo pide con un nombre (botón «Crear mi negocio»); nunca automáticamente.
  if v_tipo = 'profesional' or (v_tipo = 'embajador' and nullif(trim(coalesce(p_nombre, '')), '') is null) then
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

  -- La página pública de la sucursal principal vive en business_settings: nace en mantenimiento.
  insert into business_settings (business_id, schedule)
  values (v_biz, jsonb_build_object('_publicSiteStatus', jsonb_build_object('maintenance', true)))
  on conflict (business_id) do nothing;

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

-- ── Embajador que después se suma al negocio que recomendó ───────────────────────
-- Al registrarse el negocio ya se rechaza el autorreferido. Si más tarde el embajador se incorpora a su equipo
-- (con cualquier rol) o pasa a ser su dueño, la recomendación NO se borra (puede ser legítima: recomendó el
-- negocio y después lo contrataron), pero queda «pendiente» de revisión de Clippr y queda en el historial.
-- Clippr la confirma (sigue igual) o la corrige (otro embajador o ninguno). Una vez confirmada, no vuelve a
-- marcarse para el mismo embajador. Nunca bloquea la incorporación al equipo ni el cambio de dueño.
create function public._embajador_marcar_revision(p_business uuid, p_user uuid, p_detalle jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_emb uuid;
begin
  if p_business is null or p_user is null then return; end if;
  update embajador_atribuciones a set revision = 'pendiente', revision_desde = now(), updated_at = now()
    from embajadores e
   where a.business_id = p_business and a.embajador_id = e.id and e.user_id = p_user and a.revision is null
  returning a.embajador_id into v_emb;
  if v_emb is not null then
    insert into embajador_historial (actor, accion, embajador_id, business_id, despues, motivo)
    values (auth.uid(), 'atribucion_en_revision', v_emb, p_business, p_detalle, 'embajador_en_el_negocio');
  end if;
exception when others then
  raise warning 'embajador revisión: %', sqlerrm;
end $$;

create function public._embajador_revisar_integrante()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.auth_user_id is not null and new.status = 'active'
     and (tg_op = 'INSERT' or old.auth_user_id is distinct from new.auth_user_id or old.status is distinct from 'active') then
    perform public._embajador_marcar_revision(new.business_id, new.auth_user_id, jsonb_build_object('rol', new.role));
  end if;
  return null;
end $$;
create trigger embajador_revisar_integrante
after insert or update of auth_user_id, status on public.team_members
for each row execute function public._embajador_revisar_integrante();

create function public._embajador_revisar_dueno()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_id is distinct from old.owner_id then
    perform public._embajador_marcar_revision(new.id, new.owner_id, jsonb_build_object('rol', 'propietario'));
  end if;
  return null;
end $$;
create trigger embajador_revisar_dueno
after update of owner_id on public.businesses
for each row execute function public._embajador_revisar_dueno();

-- Clippr confirma que la recomendación es legítima (para corregirla se usa admin_atribucion_corregir_v1).
create function public.admin_atribucion_confirmar_v1(p_business uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare
  a embajador_atribuciones;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribí el motivo del cambio'; end if;
  select * into a from embajador_atribuciones where business_id = p_business for update;
  if a.business_id is null then raise exception 'Ese negocio no tiene embajador'; end if;
  if a.revision is distinct from 'pendiente' then raise exception 'No hay nada pendiente de revisión'; end if;
  update embajador_atribuciones set revision = 'confirmada', updated_at = now() where business_id = p_business;
  insert into embajador_historial (actor, accion, embajador_id, business_id, antes, despues, motivo)
  values (auth.uid(), 'atribucion_confirmada', a.embajador_id, p_business,
          jsonb_build_object('revision', 'pendiente'), jsonb_build_object('revision', 'confirmada'), trim(p_motivo));
end $$;

-- ── Permisos de ejecución ─────────────────────────────────────────────────────
revoke all on function public._embajador_porcentaje(uuid), public._embajador_nuevo_codigo(text), public._embajador_autorreferido(uuid, uuid),
  public._embajador_atribuir_negocio(), public._telefono_norm(text), public._embajador_marcar_revision(uuid, uuid, jsonb),
  public._embajador_revisar_integrante(), public._embajador_revisar_dueno() from public, anon, authenticated;
revoke all on function public.embajador_unirme_v1(boolean, text, text), public.embajador_mi_panel_v1(),
  public.embajador_guardar_datos_cobro_v1(text, text, text), public.embajador_codigo_info_v1(text),
  public.admin_embajadores_v1(), public.admin_embajador_actualizar_v1(uuid, text, numeric, text, text),
  public.admin_categoria_porcentaje_v1(text, numeric, text), public.admin_config_embajadores_v1(int, text),
  public.admin_atribucion_corregir_v1(uuid, uuid, text), public.admin_embajador_historial_v1(int),
  public.admin_atribucion_confirmar_v1(uuid, text) from public, anon;
grant execute on function public.embajador_unirme_v1(boolean, text, text), public.embajador_mi_panel_v1(),
  public.embajador_guardar_datos_cobro_v1(text, text, text),
  public.admin_embajadores_v1(), public.admin_embajador_actualizar_v1(uuid, text, numeric, text, text),
  public.admin_categoria_porcentaje_v1(text, numeric, text), public.admin_config_embajadores_v1(int, text),
  public.admin_atribucion_corregir_v1(uuid, uuid, text), public.admin_embajador_historial_v1(int),
  public.admin_atribucion_confirmar_v1(uuid, text) to authenticated;
-- La pantalla pública de registro consulta quién recomendó (solo primer nombre).
grant execute on function public.embajador_codigo_info_v1(text) to anon, authenticated;
revoke all on function public.crear_mi_negocio_v1(text) from public, anon;
grant execute on function public.crear_mi_negocio_v1(text) to authenticated;

-- Reversión: drop trigger embajador_atribuir_negocio on businesses; drop trigger embajador_revisar_dueno on businesses;
-- drop trigger embajador_revisar_integrante on team_members; drop de las funciones y tablas de arriba;
-- y volver a crear crear_mi_negocio_v1 como en 20261213140000 (rechaza siempre las cuentas de embajador).

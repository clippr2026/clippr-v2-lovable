-- Bolsa de trabajo: saber a qué aviso responde cada solicitud y verlas con su estado (todos los negocios y sucursales).
-- No cambia datos existentes ni las funciones que ya usa la app.

alter table public.join_requests add column if not exists posting_id uuid references public.job_postings(id) on delete set null;
create index if not exists join_requests_posting_idx on public.join_requests (posting_id) where posting_id is not null;

-- Postularse guarda también el aviso. Se parte de la versión que está funcionando; si no es la esperada, no se cambia nada.
do $$
declare
  v_def text := pg_get_functiondef('public.apply_to_posting(uuid)'::regprocedure);
  v_a text := E'set status = ''pending'', initiated_by = ''professional'', decided_at = null, employee_id = null, created_at = now(),';
  v_b text := 'insert into public.join_requests (business_id, user_id, initiated_by, branch_id) values (v_biz, v_uid, ''professional'', v_branch);';
begin
  if (length(v_def) - length(replace(v_def, v_a, ''))) <> length(v_a) or (length(v_def) - length(replace(v_def, v_b, ''))) <> length(v_b) then
    raise exception 'apply_to_posting no es la versión esperada';
  end if;
  v_def := replace(v_def, v_a, v_a || ' posting_id = p_posting,');
  v_def := replace(v_def, v_b, 'insert into public.join_requests (business_id, user_id, initiated_by, branch_id, posting_id) values (v_biz, v_uid, ''professional'', v_branch, p_posting);');
  execute v_def;
end $$;

-- Solicitudes de empleo y de alquiler juntas. direccion: recibida | enviada. estado: pendiente | aceptada | rechazada | bloqueada.
-- El contacto (WhatsApp e Instagram) solo sale cuando las dos partes aceptaron.
create or replace function public.bolsa_solicitudes(p_business uuid, p_branch uuid default null)
returns table(id uuid, tipo text, direccion text, estado text, aviso_id uuid, aviso text, created_at timestamptz,
  user_id uuid, full_name text, avatar_url text, zone text, experience_since date, specialties text[], bio text,
  nationality text, photos text[], birth_date date, whatsapp text, instagram text, reviews_count integer, reviews_avg numeric)
language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not public.bolsa_is_admin(p_business) then raise exception 'sin_permiso'; end if;
  return query
    with s as (
      select r.id, 'empleo'::text as tipo,
             case when r.initiated_by = 'business' then 'enviada' else 'recibida' end as direccion,
             case
               when r.status = 'blocked' then 'bloqueada'
               when r.status = 'rejected' then 'rechazada'
               -- Una invitación del negocio que la persona aceptó queda en «pending».
               when r.status = 'accepted' or (r.status = 'pending' and r.initiated_by = 'business') then 'aceptada'
               else 'pendiente'
             end as estado,
             case when r.initiated_by = 'professional' then jp.id end as aviso_id,
             case when r.initiated_by = 'professional' then jp.title end as aviso,
             r.created_at, r.user_id,
             coalesce(case when r.initiated_by = 'professional' then jp.branch_id end, r.branch_id, public._sucursal_principal(p_business)) as sucursal
      from public.join_requests r
      left join public.job_postings jp on jp.id = r.posting_id
      where r.business_id = p_business and r.status in ('pending', 'invited', 'accepted', 'rejected', 'blocked')
      union all
      select q.id, 'alquiler', 'recibida',
             case q.status when 'accepted' then 'aceptada' when 'rejected' then 'rechazada' else 'pendiente' end,
             jp.id, jp.title, q.created_at, q.user_id,
             coalesce(jp.branch_id, public._sucursal_principal(p_business))
      from public.rental_requests q
      join public.job_postings jp on jp.id = q.posting_id
      where q.business_id = p_business
    )
    select s.id, s.tipo, s.direccion, s.estado, s.aviso_id, s.aviso, s.created_at, s.user_id,
           pp.full_name, pp.avatar_url, pp.zone, pp.experience_since, pp.specialties, pp.bio, pp.nationality, pp.photos,
           case when s.direccion = 'enviada' and s.estado <> 'aceptada' then null else pr.birth_date end,
           case when s.estado = 'aceptada' then pr.whatsapp end,
           case when s.estado = 'aceptada' then pp.instagram end,
           coalesce(rv.cnt, 0)::integer, rv.avg_rating
    from s
    join public.professional_profiles pp on pp.user_id = s.user_id
    left join public.professional_private pr on pr.user_id = s.user_id
    left join lateral (
      select count(*) as cnt, round(avg(rw.rating), 1) as avg_rating
      from public.reviews rw join public.employees e on e.id = rw.professional_id
      where e.user_id = s.user_id and rw.status = 'published'
    ) rv on true
    where (p_branch is null or s.sucursal = p_branch)
      and public.user_can_access_branch(p_business, s.sucursal)
    order by (s.estado = 'pendiente') desc, s.created_at desc;
end;
$function$;
revoke all on function public.bolsa_solicitudes(uuid, uuid) from public, anon;
grant execute on function public.bolsa_solicitudes(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

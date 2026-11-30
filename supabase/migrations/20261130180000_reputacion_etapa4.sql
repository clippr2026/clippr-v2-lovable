-- ============================================================================
-- Reputación y reseñas · Etapa 4 (moderación de Clippr)  (APLICADO en producción el 30/11/2026)
-- ============================================================================
-- Solo agrega una función de lectura para el panel de Clippr: las denuncias sin
-- resolver y las reseñas retiradas. Retirar, restaurar y descartar ya existen
-- (review_moderate, etapa 1). Reversión: drop function public.review_moderation_queue();
-- ============================================================================
begin;
set local lock_timeout = '5s';

create or replace function public.review_moderation_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.plataforma_admins p where p.user_id = auth.uid()) then
    raise exception 'Solo la administración de Clippr puede moderar';
  end if;
  return (
    with datos as (
      select r.id, r.status, r.removed_at, r.removal_reason,
             jsonb_build_object(
               'id', r.id, 'negocio', b.name, 'profesional', r.professional_name, 'cliente', r.client_name,
               'estrellas', r.rating, 'comentario', r.comment, 'fecha', r.review_date, 'verificada', r.verified,
               'retirada', r.removed_at, 'motivo_retiro', r.removal_reason,
               'denuncias', coalesce((
                 select jsonb_agg(jsonb_build_object('motivo', x.reason, 'detalle', x.detail, 'quien', x.reporter_kind, 'fecha', x.created_at) order by x.created_at)
                   from public.review_reports x where x.review_id = r.id and x.resolved_at is null), '[]'::jsonb)
             ) as ficha,
             (select min(x.created_at) from public.review_reports x where x.review_id = r.id and x.resolved_at is null) as pedida
        from public.reviews r
        join public.businesses b on b.id = r.business_id
    )
    select jsonb_build_object(
      'pendientes', coalesce((select jsonb_agg(ficha order by pedida) from datos where pedida is not null and status <> 'removed'), '[]'::jsonb),
      'retiradas', coalesce((select jsonb_agg(ficha order by removed_at desc) from datos where status = 'removed'), '[]'::jsonb))
  );
end;
$$;
revoke all on function public.review_moderation_queue() from public, anon;
grant execute on function public.review_moderation_queue() to authenticated;

commit;

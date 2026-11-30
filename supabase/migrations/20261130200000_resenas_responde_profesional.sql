-- ============================================================================
-- Reseñas: responde solo el profesional  (APLICADO en producción el 30/11/2026)
-- ============================================================================
-- El negocio deja de poder responder (las reseñas se ven en el perfil del profesional).
-- Los dos siguen pudiendo denunciar. Solo reemplaza una función; no toca datos.
-- Reversión: volver a la definición de review_reply de 20261130100000_reputacion_etapa1.sql.
-- ============================================================================
begin;
set local lock_timeout = '5s';

-- Misma firma que antes; p_as solo admite 'professional'.
create or replace function public.review_reply(p_review uuid, p_as text, p_text text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_text text := nullif(trim(coalesce(p_text, '')), '');
begin
  if p_as is distinct from 'professional' or auth.uid() is null then
    raise exception 'Las reseñas las responde el profesional';
  end if;
  update public.reviews
     set professional_reply = v_text, professional_reply_at = case when v_text is null then null else now() end
   where id = p_review and status = 'published' and professional_user_id = auth.uid();
  if not found then raise exception 'No podés responder esta reseña'; end if;
end;
$$;

commit;

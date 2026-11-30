-- ============================================================================
-- Reseñas: responden el negocio y el profesional  (APLICADO en producción el 30/11/2026)
-- ============================================================================
-- Vuelve a admitir la respuesta del negocio (dueño, administradores y socios),
-- aparte de la del profesional. Solo reemplaza una función; no toca datos.
-- Reversión: la definición de 20261130200000_resenas_responde_profesional.sql.
-- ============================================================================
begin;
set local lock_timeout = '5s';

-- p_as: 'business' (el negocio, respuesta pública) o 'professional' (quien la recibió). Texto vacío = quitar.
create or replace function public.review_reply(p_review uuid, p_as text, p_text text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_text text := nullif(trim(coalesce(p_text, '')), '');
begin
  select * into r from public.reviews where id = p_review and status = 'published';
  if not found or auth.uid() is null then raise exception 'No podés responder esta reseña'; end if;
  if p_as = 'business' and public.bolsa_is_admin(r.business_id) then
    update public.reviews set business_reply = v_text, business_reply_at = case when v_text is null then null else now() end,
           business_reply_by = case when v_text is null then null else auth.uid() end where id = p_review;
  elsif p_as = 'professional' and r.professional_user_id = auth.uid() then
    update public.reviews set professional_reply = v_text, professional_reply_at = case when v_text is null then null else now() end
     where id = p_review;
  else
    raise exception 'No podés responder esta reseña';
  end if;
end;
$$;

commit;

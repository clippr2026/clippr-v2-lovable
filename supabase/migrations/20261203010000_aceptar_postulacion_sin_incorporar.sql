-- ============================================================================
-- Bolsa de trabajo: aceptar una postulación sin sumar a la persona al equipo
-- ============================================================================
-- decide_join_request suma la acción 'accept': la postulación queda «accepted» (se habilita el
-- contacto), pero NO crea ficha ni acceso. Sumarla al equipo se hace con la invitación por QR o código.
-- Igual que decide_rental_request('accept'), que ya funcionaba así.
-- No toca turnos, cobros, propinas, comisiones ni cajas. No cambia datos.
-- Reversión: volver a la versión anterior de decide_join_request (sin el bloque 'accept').
-- ============================================================================
begin;
set local lock_timeout = '5s';
create or replace function public.decide_join_request(p_id uuid, p_action text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_req record;
begin
  select * into v_req from public.join_requests where id = p_id;
  if not found or not public.bolsa_is_admin(v_req.business_id) then raise exception 'sin_permiso'; end if;
  if p_action = 'accept' then
    update public.join_requests set status = 'accepted', decided_at = now() where id = p_id and status = 'pending';
    if not found then raise exception 'ya_resuelta'; end if;
  elsif p_action = 'reject' then
    update public.join_requests set status = 'rejected', decided_at = now() where id = p_id;
  elsif p_action = 'block' then
    update public.join_requests set status = 'blocked', decided_at = now() where id = p_id;
  elsif p_action = 'unblock' then
    update public.join_requests set status = 'rejected', decided_at = now() where id = p_id and status = 'blocked';
  else
    raise exception 'accion_invalida';
  end if;
end;
$function$;
notify pgrst, 'reload schema';
commit;

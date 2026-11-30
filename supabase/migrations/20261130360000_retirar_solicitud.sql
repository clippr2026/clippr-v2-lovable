-- La persona que envió una solicitud puede retirarla mientras espera aprobación.
begin;
create function public.withdraw_team_invitation(p_code text)
returns void language plpgsql security definer set search_path to 'public' as $f$
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '42501'; end if;
  update public.team_invitations
     set status = 'cancelled', decided_by = auth.uid(), decided_at = now()
   where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
     and claimed_by = auth.uid() and status = 'awaiting';
  if not found then raise exception 'invitacion_no_disponible'; end if;
end
$f$;
revoke execute on function public.withdraw_team_invitation(text) from public, anon, authenticated;
grant execute on function public.withdraw_team_invitation(text) to authenticated;
notify pgrst, 'reload schema';
commit;

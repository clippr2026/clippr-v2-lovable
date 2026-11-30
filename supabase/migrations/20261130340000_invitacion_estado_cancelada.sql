-- Distingue las invitaciones canceladas y no muestra datos del negocio si ya no sirven.
begin;

create or replace function public.team_invitation_preview(p_code text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
declare
  v record;
begin
  select i.*, b.name as business_name, coalesce(nullif(b.avatar_url, ''), nullif(b.logo_url, '')) as logo_url, s.name as branch_name into v
    from public.team_invitations i join public.businesses b on b.id = i.business_id
    left join public.branches s on s.id = i.branch_id
   where i.code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  v.status := case
      when v.status = 'pending' and v.expires_at <= now() then 'expired'
      when v.status = 'pending' then 'pending'
      when v.claimed_by is not null and v.claimed_by = auth.uid() then v.status
      when v.status = 'cancelled' then 'cancelled'
      else 'used' end;
  -- Una invitación que ya no sirve no muestra datos del negocio.
  if v.status not in ('pending', 'awaiting', 'accepted') then
    return jsonb_build_object('status', v.status);
  end if;
  return jsonb_build_object(
    'status', v.status, 'business_name', v.business_name, 'logo_url', v.logo_url, 'branch_name', v.branch_name,
    'role', v.role, 'job_title', v.job_title, 'expires_at', v.expires_at);
end
$f$;

notify pgrst, 'reload schema';
commit;

-- Unirme: la invitación muestra logo y sucursal, y cada persona ve el estado de sus solicitudes.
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
  return jsonb_build_object(
    'status', case
      when v.status = 'pending' and v.expires_at <= now() then 'expired'
      when v.status = 'pending' then 'pending'
      when v.claimed_by is not null and v.claimed_by = auth.uid() then v.status
      else 'used' end,
    'business_name', v.business_name, 'logo_url', v.logo_url, 'branch_name', v.branch_name, 'role', v.role, 'job_title', v.job_title, 'expires_at', v.expires_at);
end
$f$;

-- Las solicitudes de la persona conectada, con su estado.
create function public.my_team_invitations()
returns table (code text, status text, business_name text, logo_url text, branch_name text, role text, job_title text, claimed_at timestamptz)
language sql stable security definer set search_path to 'public' as $f$
  select i.code, i.status, b.name, coalesce(nullif(b.avatar_url, ''), nullif(b.logo_url, '')), s.name, i.role, i.job_title, i.claimed_at
    from public.team_invitations i join public.businesses b on b.id = i.business_id
    left join public.branches s on s.id = i.branch_id
   where i.claimed_by = auth.uid() and i.claimed_at > now() - interval '30 days'
   order by i.claimed_at desc limit 10
$f$;
revoke execute on function public.my_team_invitations() from public, anon, authenticated;
grant execute on function public.my_team_invitations() to authenticated;

notify pgrst, 'reload schema';
commit;

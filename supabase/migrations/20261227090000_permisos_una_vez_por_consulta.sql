-- Cobros y turnos: el permiso «¿es admin de este negocio?» / «¿puede entrar a este negocio?» se resolvía fila por fila
-- (≈0,4 ms cada una), y las pantallas con cientos de cobros tardaban segundos. Ahora se resuelve una vez por consulta:
-- se arma la lista de negocios del usuario con LAS MISMAS funciones de siempre y cada fila solo se busca en la lista.
-- Nadie gana ni pierde acceso. No toca datos ni las reglas de escritura (WITH CHECK queda igual).
--
-- Para volver atrás:
--   alter policy payments_select_by_business on public.payments using (clippr_can_access_business(business_id));
--   alter policy prof_scope_payments on public.payments
--     using (is_business_admin(business_id) or (employee_id = current_professional_id()));
--   alter policy prof_scope_appointments on public.appointments
--     using (is_business_admin(business_id) or (employee_id = current_professional_id()));

create or replace function public.clippr_mis_negocios()
returns setof uuid language sql stable security definer set search_path = public as $$
  select c.b from (
    select business_id b from public.profiles where id = auth.uid()
    union
    select business_id from public.team_members where auth_user_id = auth.uid()
  ) c
  where public.clippr_can_access_business(c.b)
$$;

create or replace function public.clippr_mis_negocios_admin()
returns setof uuid language sql stable security definer set search_path = public as $$
  select c.b from (
    select business_id b from public.profiles where id = auth.uid()
    union
    select business_id from public.team_members where auth_user_id = auth.uid()
  ) c
  where public.is_business_admin(c.b)
$$;

revoke all on function public.clippr_mis_negocios() from public, anon;
revoke all on function public.clippr_mis_negocios_admin() from public, anon;
grant execute on function public.clippr_mis_negocios() to authenticated, service_role;
grant execute on function public.clippr_mis_negocios_admin() to authenticated, service_role;

alter policy payments_select_by_business on public.payments
  using (business_id in (select public.clippr_mis_negocios()));

-- Sin WITH CHECK propio, la regla de lectura también valía para escribir: se deja escrita como estaba.
alter policy prof_scope_payments on public.payments
  using (business_id in (select public.clippr_mis_negocios_admin()) or employee_id = (select public.current_professional_id()))
  with check (public.is_business_admin(business_id) or (employee_id = public.current_professional_id()));

alter policy prof_scope_appointments on public.appointments
  using (business_id in (select public.clippr_mis_negocios_admin()) or employee_id = (select public.current_professional_id()))
  with check (public.is_business_admin(business_id) or (employee_id = public.current_professional_id()));

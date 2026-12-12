-- Sucursal nueva: arranca vacía pero con la misma configuración de caja y límites de reserva que la principal.
create or replace function public._sucursal_config_vacia()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_base jsonb;
begin
  if not coalesce(new.is_principal, false) then
    select jsonb_strip_nulls(jsonb_build_object('_caja', schedule->'_caja', '_settings', schedule->'_settings'))
      into v_base from public.business_settings where business_id = new.business_id;
    insert into public.branch_settings (business_id, branch_id, schedule)
    values (new.business_id, new.id,
            coalesce(v_base, '{}'::jsonb) || jsonb_build_object('_publicSiteStatus', jsonb_build_object('maintenance', true)))
    on conflict (business_id, branch_id) do nothing;
  end if;
  return new;
end $$;

-- Sucursales secundarias existentes (Recoleta): completar lo que les falte, sin pisar lo que ya tengan.
update public.branch_settings s
   set schedule = jsonb_strip_nulls(jsonb_build_object('_caja', b.schedule->'_caja', '_settings', b.schedule->'_settings')) || s.schedule
  from public.business_settings b, public.branches br
 where br.id = s.branch_id and b.business_id = s.business_id and not coalesce(br.is_principal, false);

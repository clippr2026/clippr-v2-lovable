-- Sucursal nueva: además de la configuración de caja/reservas, arranca con Finanzas lista (objetivo de reserva copiado
-- de la principal, reserva en 0, inicio hoy). No copia saldos ni movimientos.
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

    insert into public.finance_settings (business_id, branch_id, start_date, reserve_target_months, reserve_amount)
    select f.business_id, new.id, (now() at time zone 'America/Argentina/Buenos_Aires')::date, f.reserve_target_months, 0
      from public.finance_settings f
     where f.business_id = new.business_id and f.branch_id = public._sucursal_principal(new.business_id)
    on conflict do nothing;
  end if;
  return new;
end $$;

-- Un profesional con «puede agregar turnos» en su propio panel (Equipo) también puede registrar al cliente
-- nuevo de ese turno. Antes la base solo miraba los permisos de Agenda, Caja o Clientes del rol, y al crear una
-- reserva con un cliente nuevo desde Mi Panel respondía «Tu rol no tiene permiso para registrar clientes».
-- General: vale para todo negocio, sucursal y profesional; lee el mismo interruptor que usa la pantalla
-- (business_settings.schedule._employeeAgendaAdd por perfil de profesional). El resto queda igual: sigue
-- pudiendo registrar solo en sucursales a las que tiene acceso y sigue sin ver teléfono ni correo de otros.
create or replace function public._clientes_puede_registrar(p_business uuid, p_branch uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select case public._clientes_acceso(p_business)
    when 'total' then true
    when 'sucursal' then (p_branch is null or public.user_can_access_branch(p_business, p_branch))
      and (public._clientes_permiso(p_business, 'clientes') or public._clientes_permiso(p_business, 'agenda')
           or public._clientes_permiso(p_business, 'caja_cobro'))
    when 'propios' then (p_branch is null or public.user_can_access_branch(p_business, p_branch))
      and (public._clientes_permiso(p_business, 'clientes') or public._clientes_permiso(p_business, 'agenda')
           or public._clientes_permiso(p_business, 'caja_cobro')
           or exists (select 1 from public.business_settings bs, unnest(public._clientes_mis_profesionales(p_business)) as e(id)
                      where bs.business_id = p_business
                        and (bs.schedule -> '_employeeAgendaAdd' ->> e.id::text) = 'true'))
    else false end
$$;

-- Reversión: volver a crear _clientes_puede_registrar como en 20261213010000_clientes_permisos_por_rol.sql.

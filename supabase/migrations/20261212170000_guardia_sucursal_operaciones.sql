-- Guardia de sucursal en todas las operaciones por sucursal (dinero, caja, agenda, catálogo, inventario, equipo,
-- asistencia, configuración y fidelización).
--
-- Problema (auditoría multisucursal 12/12/2026): las funciones del servidor que registran cobros, anulaciones,
-- movimientos de caja, adelantos, gastos, etc. corren con permisos elevados (security definer) y reciben la sucursal
-- desde la pantalla. Solo comprobaban que el usuario fuera del negocio, no que tuviera acceso a ESA sucursal, así que
-- un integrante de Recoleta podía, llamando directo al servidor, registrar o modificar operaciones de Monserrat
-- (y al revés). La pantalla no lo permite; la base tampoco debe permitirlo.
--
-- Corrección en el origen, para todas las sucursales actuales y futuras: un trigger común en cada tabla de
-- operaciones por sucursal. Si quien opera es integrante del negocio (dueño, socio, encargado, recepcionista o
-- profesional) y no tiene acceso a la sucursal de la fila (la nueva o, al modificar/borrar, la anterior), se rechaza.
-- No afecta: procesos del servidor sin usuario (cron, funciones con clave de servicio), clientes que reservan u
-- opinan (no son integrantes; sus funciones ya validan), ni filas sin sucursal. Quedan fuera a propósito: clients
-- (un cliente puede atenderse en cualquier sucursal), reviews (las escriben clientes) y la membresía del equipo
-- (team_members / team_member_branches / join_requests: ya la controlan sus propias funciones por rol). No cambia ningún dato existente.
--
-- Reversión: drop trigger zz_guardia_sucursal on <cada tabla>; drop function public._guardia_sucursal_operacion();

create or replace function public._guardia_sucursal_operacion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_nueva uuid;
  v_vieja uuid;
begin
  if v_uid is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    v_business := old.business_id; v_vieja := old.branch_id;
  else
    v_business := new.business_id; v_nueva := new.branch_id;
    if tg_op = 'UPDATE' then v_vieja := old.branch_id; end if;
  end if;
  -- Solo para integrantes del negocio; el resto lo resuelven las funciones y políticas de siempre.
  if not public.user_is_business_member(v_business)
     and not exists (select 1 from public.profiles pr where pr.id = v_uid and pr.business_id = v_business) then
    return coalesce(new, old);
  end if;
  if (v_nueva is not null and not public.user_can_access_branch(v_business, v_nueva))
     or (v_vieja is not null and v_vieja is distinct from v_nueva and not public.user_can_access_branch(v_business, v_vieja)) then
    raise exception 'No tenés acceso a esta sucursal.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    -- dinero y caja
    'payments', 'payment_collections', 'cash_movements', 'cash_sessions', 'caja_cierres', 'caja_ajustes_posteriores',
    'caja_cierre_extensiones', 'closures', 'expenses', 'payable_expenses', 'fixed_expense_defs', 'fixed_expense_payments',
    'finance_movements', 'finance_settings', 'payment_method_fees', 'professional_advances', 'settlement_payments',
    'autorizaciones_log', 'appointment_deposits',
    -- agenda, catálogo e inventario
    'appointments', 'clientes_no_atendidos', 'price_catalog', 'stock_movements',
    -- equipo, asistencia y configuración de la sucursal
    'employees', 'work_sessions', 'attendance_adjustments', 'attendance_confirmations', 'lateness_discounts',
    'lateness_rules', 'branch_checkin_codes', 'branch_settings', 'team_invitations', 'job_postings',
    -- fidelización
    'fidelizacion_programas', 'fidelizacion_codigos', 'fidelizacion_tarjetas'
  ] loop
    execute format('drop trigger if exists zz_guardia_sucursal on public.%I', t);
    execute format('create trigger zz_guardia_sucursal before insert or update or delete on public.%I
                    for each row execute function public._guardia_sucursal_operacion()', t);
  end loop;
end $$;

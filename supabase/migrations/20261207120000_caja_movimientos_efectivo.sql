-- Caja → "Movimientos de efectivo": aportes y retiros de efectivo de la caja, conectados con Finanzas.
--
-- Una sola función (caja_movimiento_efectivo_v1) registra el movimiento en Caja (cash_movements) y, si Finanzas está
-- configurada, su reflejo en Finanzas, sin duplicar:
--   · aporte  / fondos  (cambio que sale de los fondos del negocio): sube la caja y baja los fondos acumulados → el total no cambia.
--   · aporte  / externo (capital que pone un propietario o socio): sube la caja; ya entra a los fondos cuando se cierra la caja,
--                        por eso en el libro queda solo como constancia (origin 'caja', no suma dos veces).
--   · retiro  / fondos  (el dinero sigue siendo del negocio: caja fuerte, banco): baja la caja y sube los fondos acumulados → total igual.
--   · retiro  / personal (propietario o socio): lo registra finanzas_retirar_v1 (baja los fondos, no es gasto).
-- Los aportes/retiros hacia o desde fondos los puede registrar cualquier miembro del negocio que opere la caja (menos profesionales),
-- sin ver nada de Finanzas; los externos y personales exigen acceso a Finanzas.
-- Además, la anulación de un movimiento de Finanzas revierte el de Caja con el tipo contrario (antes siempre era un ingreso).
-- No modifica filas existentes: solo funciones. Cómo revertirlo: drop function public.caja_movimiento_efectivo_v1(uuid, uuid, text, text, numeric, text, text);
-- y volver a crear finanzas_anular_movimiento_v1 desde 20261207020000_finanzas.sql.

create or replace function public.caja_movimiento_efectivo_v1(
  p_business uuid,
  p_branch uuid,
  p_tipo text,
  p_destino text,
  p_amount numeric,
  p_note text default null,
  p_user_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cash uuid;
  v_rol text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null or not public.user_is_business_member(p_business) then
    raise exception 'No tenés acceso a la caja de este negocio.';
  end if;
  select role into v_rol from public.profiles where id = auth.uid();
  if v_rol = 'profesional' then
    raise exception 'Los profesionales no registran movimientos de efectivo.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'El importe debe ser mayor a cero.';
  end if;
  if p_tipo not in ('aporte', 'retiro') then
    raise exception 'Tipo de movimiento no válido.';
  end if;
  if (p_tipo = 'aporte' and p_destino not in ('fondos', 'externo')) or (p_tipo = 'retiro' and p_destino not in ('fondos', 'personal')) then
    raise exception 'Origen o destino del dinero no válido.';
  end if;

  if p_destino = 'personal' then
    -- El retiro personal baja los fondos y queda en el historial del propietario o socio (también registra el retiro en Caja).
    return public.finanzas_retirar_v1(p_business, auth.uid(), p_amount, 'efectivo', 'caja', v_note, p_user_name);
  end if;
  if p_destino = 'externo' and not public.finanzas_can_access(p_business) then
    raise exception 'Solo propietarios y socios pueden registrar un aporte de capital.';
  end if;

  insert into public.cash_movements (business_id, branch_id, type, amount, method, note, created_by, usuario_id)
  values (p_business, p_branch, case when p_tipo = 'aporte' then 'ingreso' else 'retiro' end, p_amount, 'efectivo',
          coalesce(v_note, case when p_tipo = 'aporte' then 'Aporte de efectivo' else 'Retiro de efectivo' end), p_user_name, auth.uid())
  returning id into v_cash;

  -- Reflejo en Finanzas: solo si ya está configurada.
  if exists (select 1 from public.finance_settings where business_id = p_business) then
    if p_tipo = 'aporte' and p_destino = 'externo' then
      insert into public.finance_movements (business_id, kind, account, delta, origin, payment_method, partner_id, cash_movement_id, note, created_by, created_by_name)
      values (p_business, 'aporte', 'efectivo', p_amount, 'caja', 'efectivo', auth.uid(), v_cash, v_note, auth.uid(), p_user_name);
    elsif p_tipo = 'aporte' then
      insert into public.finance_movements (business_id, kind, account, delta, origin, payment_method, cash_movement_id, note, created_by, created_by_name)
      values (p_business, 'traspaso', 'efectivo', -p_amount, 'fondos', 'efectivo', v_cash, coalesce(v_note, 'Cambio para la caja'), auth.uid(), p_user_name);
    else
      insert into public.finance_movements (business_id, kind, account, delta, origin, payment_method, cash_movement_id, note, created_by, created_by_name)
      values (p_business, 'traspaso', 'efectivo', p_amount, 'fondos', 'efectivo', v_cash, coalesce(v_note, 'Retiro de la caja a fondos del negocio'), auth.uid(), p_user_name);
    end if;
  end if;
  return v_cash;
end;
$$;
revoke all on function public.caja_movimiento_efectivo_v1(uuid, uuid, text, text, numeric, text, text) from public, anon;
grant execute on function public.caja_movimiento_efectivo_v1(uuid, uuid, text, text, numeric, text, text) to authenticated;

-- La anulación revierte el movimiento de Caja con el tipo contrario (retiro ↔ ingreso).
create or replace function public.finanzas_anular_movimiento_v1(p_id uuid, p_reason text default null, p_user_name text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.finance_movements%rowtype;
  v_new uuid;
begin
  select * into m from public.finance_movements where id = p_id;
  if not found then raise exception 'El movimiento no existe.'; end if;
  if not public.finanzas_can_access(m.business_id) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  if m.reverses_id is not null then raise exception 'Una anulación no se puede anular.'; end if;
  if exists (select 1 from public.finance_movements where reverses_id = m.id) then
    raise exception 'Ese movimiento ya fue anulado.';
  end if;
  if m.cash_movement_id is not null then
    insert into public.cash_movements (business_id, type, amount, method, note, created_by, usuario_id)
    select cm.business_id, case when cm.type = 'retiro' then 'ingreso' else 'retiro' end, cm.amount, cm.method, 'Anulación de movimiento', p_user_name, auth.uid()
      from public.cash_movements cm where cm.id = m.cash_movement_id;
  end if;
  insert into public.finance_movements (business_id, kind, account, delta, origin, payment_method, partner_id, group_id, reverses_id, note, created_by, created_by_name)
  values (m.business_id, m.kind, m.account, -m.delta, m.origin, m.payment_method, m.partner_id, m.group_id, m.id,
          'Anulación' || coalesce(': ' || nullif(btrim(p_reason), ''), ''), auth.uid(), p_user_name)
  returning id into v_new;
  if m.kind = 'traspaso' and m.group_id is not null then
    insert into public.finance_movements (business_id, kind, account, delta, group_id, reverses_id, note, created_by, created_by_name)
    select o.business_id, o.kind, o.account, -o.delta, o.group_id, o.id, 'Anulación', auth.uid(), p_user_name
      from public.finance_movements o
     where o.group_id = m.group_id and o.id <> m.id and o.reverses_id is null
       and not exists (select 1 from public.finance_movements r where r.reverses_id = o.id);
  end if;
  return v_new;
end;
$$;
revoke all on function public.finanzas_anular_movimiento_v1(uuid, text, text) from public, anon;
grant execute on function public.finanzas_anular_movimiento_v1(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';

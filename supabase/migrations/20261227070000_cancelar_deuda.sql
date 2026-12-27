-- Cancelar la deuda de un cliente (dejar de cobrar el saldo) y volver a activarla.
-- La venta, lo ya cobrado, la caja, los cierres y las comisiones no se modifican: el saldo cancelado queda como una venta
-- que nunca se terminó de cobrar (no suma en caja ni habilita comisión), y deja de figurar como deuda.
alter table public.payments add column if not exists debt_cancelled_at timestamptz;

alter table public.payment_authorization_log drop constraint payment_authorization_log_action_type_check;
alter table public.payment_authorization_log add constraint payment_authorization_log_action_type_check
  check (action_type in ('correction', 'void', 'restoration', 'deletion', 'debt_cancel', 'debt_restore'));

create or replace function public._deuda_cancelada_guardia()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.debt_cancelled_at is distinct from old.debt_cancelled_at then
    -- Solo la función autorizada puede cancelar o reactivar.
    if auth.uid() is not null and coalesce(current_setting('clippr.cancelar_deuda', true), '') <> '1' then
      raise exception 'La deuda solo se puede cancelar con autorización.' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.debt_cancelled_at is not null and new.status in ('pendiente', 'parcial', 'cobrado') then
    if old.status in ('pendiente', 'parcial') and new.collected_amount > old.collected_amount then
      raise exception 'Esta deuda fue cancelada. Volvé a activarla para poder cobrarla.';
    end if;
    -- Si cambió el importe o se revirtió un cobro, el saldo ya no es el que se canceló: vuelve a figurar.
    if new.total is distinct from old.total or new.collected_amount is distinct from old.collected_amount then
      new.debt_cancelled_at := null;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public._deuda_cancelada_guardia() from public, anon, authenticated;

drop trigger if exists trg_deuda_cancelada_guardia on public.payments;
create trigger trg_deuda_cancelada_guardia
  before update of debt_cancelled_at, total, collected_amount on public.payments
  for each row execute function public._deuda_cancelada_guardia();

create or replace function public.cancelar_deuda(
  p_business_id uuid,
  p_payment_ids uuid[],
  p_password text,
  p_reason text,
  p_reactivar boolean default false
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business uuid;
  v_role text;
  v_name text;
  v_pay public.payments;
  v_total numeric;
  v_saldo numeric;
  v_empleado text;
  v_n integer := 0;
begin
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'El motivo es obligatorio';
  end if;
  if length(p_reason) > 50 then
    raise exception 'El motivo no puede superar los 50 caracteres';
  end if;

  select p.business_id, p.role, coalesce(nullif(trim(e.full_name), ''), nullif(trim(p.full_name), ''), 'Usuario')
    into v_business, v_role, v_name
    from public.profiles p
    left join public.employees e on e.id = p.employee_id
   where p.id = auth.uid();
  if v_business is null or v_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;
  if v_role = 'profesional' then
    raise exception 'Un profesional no puede cancelar deudas';
  end if;

  perform public._verify_caja_authorization_password(p_business_id, 'void', p_password);
  perform set_config('clippr.cancelar_deuda', '1', true);

  for v_pay in
    select * from public.payments
     where business_id = p_business_id and id = any(p_payment_ids)
     order by id
     for update
  loop
    v_total := coalesce(v_pay.total, v_pay.amount, 0);
    v_saldo := v_total - coalesce(v_pay.collected_amount, 0);
    if v_pay.status not in ('pendiente', 'parcial') or v_saldo <= 0 then
      raise exception 'Esta venta no tiene saldo pendiente';
    end if;
    -- Un doble toque no registra dos veces.
    continue when (v_pay.debt_cancelled_at is null) = p_reactivar;

    update public.payments
       set debt_cancelled_at = case when p_reactivar then null else now() end
     where id = v_pay.id;

    select e.full_name into v_empleado from public.employees e where e.id = v_pay.employee_id;
    insert into public.payment_authorization_log (
      business_id, payment_id, action_type, reason, performed_by, performed_by_name, impact_note, before_snapshot, after_snapshot
    ) values (
      p_business_id, v_pay.id, case when p_reactivar then 'debt_restore' else 'debt_cancel' end, trim(p_reason), auth.uid(), v_name,
      case when p_reactivar
        then 'El saldo vuelve a figurar como pendiente de cobro.'
        else 'El saldo no se cobra: no suma en caja ni genera comisión. Lo ya cobrado no cambió.' end,
      jsonb_build_object(
        'status', v_pay.status, 'total', v_saldo, 'total_venta', v_total, 'collected_amount', v_pay.collected_amount,
        'client_name', v_pay.client_name, 'service_name', v_pay.service_name,
        'employee_id', v_pay.employee_id, 'employee_name', v_empleado
      ),
      jsonb_build_object('status', v_pay.status, 'deuda_cancelada', not p_reactivar)
    );
    v_n := v_n + 1;
  end loop;

  perform set_config('clippr.cancelar_deuda', '', true);
  if v_n = 0 and not exists (select 1 from public.payments where business_id = p_business_id and id = any(p_payment_ids)) then
    raise exception 'Deuda no encontrada';
  end if;
  return v_n;
end;
$$;
revoke all on function public.cancelar_deuda(uuid, uuid[], text, text, boolean) from public, anon;
grant execute on function public.cancelar_deuda(uuid, uuid[], text, text, boolean) to authenticated;

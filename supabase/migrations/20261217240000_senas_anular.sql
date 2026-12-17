-- Señas: «Anular» una seña aprobada pasa a ser una acción propia (estado 'anulada'), distinta de rechazar un
-- comprobante (no le avisa al cliente ni sugiere cancelar el turno) y de devolver plata. El turno sigue vigente;
-- el ingreso se compensa igual que al revertir la aprobación y una seña anulada nunca se descuenta al cobrar.
-- Desde 'anulada' se puede volver a registrar la seña recibida. Vale para todo negocio y sucursal.

alter table public.appointment_deposits drop constraint appointment_deposits_status_check;
alter table public.appointment_deposits add constraint appointment_deposits_status_check
  check (status in ('pending','review','paid','applied','to_decide','returned','retained','rejected','expired','anulada'));

CREATE OR REPLACE FUNCTION public.record_deposit_received_v1(p_appointment_id uuid, p_amount numeric, p_method text DEFAULT 'cash'::text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a record;
  v_method text := case when p_method in ('transfer','mercadopago','cash') then p_method else 'other' end;
  v_id uuid;
begin
  select id, business_id, branch_id, status::text as status into a from public.appointments where id = p_appointment_id;
  if a.id is null then
    return jsonb_build_object('ok', false, 'error', 'Turno no encontrado');
  end if;
  if auth.uid() is null or not public.user_is_business_member(a.business_id) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'error', 'Sin permiso');
  end if;
  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object('ok', false, 'error', 'El monto debe ser mayor a 0');
  end if;
  if a.status not in ('pending', 'confirmed') then
    return jsonb_build_object('ok', false, 'code', 'bad_state', 'error', 'El turno no admite seña');
  end if;

  insert into public.appointment_deposits (business_id, branch_id, appointment_id, status, amount, paid_amount, method,
                                           approved_by, approved_at, events)
  values (a.business_id, a.branch_id, a.id, 'paid', p_amount, p_amount, v_method, auth.uid(), now(),
          jsonb_build_array(jsonb_build_object('at', now(), 'action', 'received', 'by', auth.uid(), 'note', p_note)))
  on conflict (appointment_id) do update
    set status = 'paid', amount = excluded.amount, paid_amount = excluded.paid_amount, method = excluded.method,
        approved_by = auth.uid(), approved_at = now(),
        events = public.appointment_deposits.events || jsonb_build_object('at', now(), 'action', 'received', 'by', auth.uid(), 'note', p_note)
    where public.appointment_deposits.status in ('pending', 'review', 'rejected', 'expired', 'anulada')
  returning id into v_id;

  if v_id is null then
    return jsonb_build_object('ok', false, 'code', 'bad_state', 'error', 'La seña ya fue registrada');
  end if;
  return jsonb_build_object('ok', true, 'deposit_id', v_id, 'status', 'paid');
end;
$function$;

create or replace function public.void_deposit_v1(p_deposit_id uuid, p_password text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r jsonb;
begin
  -- Mismas validaciones y el mismo contra-asiento que revertir la aprobación (contraseña, motivo, sin cobro, etc.).
  r := public.reverse_deposit_approval_v1(p_deposit_id, p_password, p_reason);
  if coalesce((r->>'ok')::boolean, false) is not true then
    return r;
  end if;
  update public.appointment_deposits
  set status = 'anulada',
      decision_note = trim(p_reason),
      events = events || jsonb_build_object('at', now(), 'action', 'voided', 'by', auth.uid(), 'note', trim(p_reason))
  where id = p_deposit_id;
  return jsonb_build_object('ok', true, 'status', 'anulada', 'monto', r->'monto', 'devolucion_de_dinero', false);
end;
$$;
revoke all on function public.void_deposit_v1(uuid, text, text) from public, anon;
grant execute on function public.void_deposit_v1(uuid, text, text) to authenticated;

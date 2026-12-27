-- Seña aprobada DESPUÉS de cancelar el turno (o de marcarlo «No asistió»).
--
-- Al cancelar un turno, la base solo pasa a «a decidir» las señas ya aprobadas. Si el comprobante todavía estaba en
-- revisión y se aprueba más tarde, la seña quedaba «pagada» en un turno cancelado y no se podía devolver ni retener.
-- Ahora queda «a decidir», con la misma sugerencia (devolver dentro del plazo, retener fuera de plazo o si no asistió).
-- El dinero entra a la caja igual que siempre: eso lo hace trg_deposit_cash_movements, que corre antes que este.
--
-- Vale para todos los negocios y sucursales. No modifica señas existentes. Idempotente.
-- Para revertir:
--   drop trigger if exists trg_deposit_turno_cancelado on public.appointment_deposits;
--   drop function if exists public._deposit_turno_cancelado();
begin;

create or replace function public._deposit_turno_cancelado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_limits jsonb;
  v_suggest text := 'retain';
begin
  select ap.status::text as status, ap.starts_at, ap.cancelled_at, ap.booking_policy
    into a from public.appointments ap where ap.id = new.appointment_id;
  if a.status is null or a.status not in ('cancelled', 'no_show') then
    return null;
  end if;

  if a.status = 'cancelled' then
    v_limits := public._booking_limits(new.business_id, new.branch_id) || coalesce(a.booking_policy, '{}'::jsonb);
    if coalesce(a.cancelled_at, now())
         <= a.starts_at - make_interval(mins => round((v_limits ->> 'minCancel')::numeric * 60)::int) then
      v_suggest := 'refund';
    end if;
  end if;

  update public.appointment_deposits
  set status = 'to_decide',
      suggested_action = v_suggest,
      events = events || jsonb_build_object('at', now(), 'action', 'to_decide', 'by', 'system', 'note', a.status)
  where id = new.id and status = 'paid';
  return null;
end;
$$;

revoke all on function public._deposit_turno_cancelado() from public, anon, authenticated;

drop trigger if exists trg_deposit_turno_cancelado on public.appointment_deposits;
create trigger trg_deposit_turno_cancelado
  after update of status on public.appointment_deposits
  for each row
  when (new.status = 'paid' and old.status is distinct from 'paid')
  execute function public._deposit_turno_cancelado();

commit;

-- Una comisión o propina anulada (status = 'voided') no se le debe al profesional: su pendiente tiene que ser 0.
-- La regla de la app (20261019030000) es anular con paid_amount = amount (pending_amount = amount - paid_amount).
-- Si una anulación llega por otro camino sin igualar paid_amount, la liquidación (pantalla y
-- prepare_settlement_run) la sumaba igual. Este trigger lo garantiza siempre. Vale para todo negocio y sucursal.
-- Restablecer una venta (status vuelve a 'pending' con paid_amount = 0) no se ve afectado.

create or replace function public._anulado_sin_pendiente()
returns trigger language plpgsql as $$
begin
  if new.status = 'voided' and new.settlement_run_id is null then
    new.paid_amount := new.amount;
  end if;
  return new;
end $$;

drop trigger if exists trg_tip_records_anulado_sin_pendiente on public.tip_records;
create trigger trg_tip_records_anulado_sin_pendiente
  before insert or update of status, paid_amount, amount on public.tip_records
  for each row execute function public._anulado_sin_pendiente();

drop trigger if exists trg_commission_records_anulado_sin_pendiente on public.commission_records;
create trigger trg_commission_records_anulado_sin_pendiente
  before insert or update of status, paid_amount, amount on public.commission_records
  for each row execute function public._anulado_sin_pendiente();

-- Las que ya están anuladas con pendiente (hoy: 1 propina de $80.000, sin liquidar ni cobros).
update public.tip_records set paid_amount = amount
where status = 'voided' and paid_amount <> amount and settlement_run_id is null;
update public.commission_records set paid_amount = amount
where status = 'voided' and paid_amount <> amount and settlement_run_id is null;

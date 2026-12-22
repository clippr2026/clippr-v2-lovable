-- Anular el pago de un gasto recurrente (Finanzas). El pago no se borra: queda en el historial como «Anulado».
--   · Devuelve el vencimiento a donde estaba (el gasto vuelve a Obligaciones pendientes).
--   · Quita el gasto que el pago había generado («Gasto del negocio» en Caja o en Fondos acumulados), igual que cuando
--     se elimina un gasto desde Caja: así el dinero vuelve a la caja del día o a los fondos.
--   · Si salió de la caja de un día que ya está cerrado, no se anula: primero hay que reabrir esa caja (no se
--     modifica un cierre ya hecho).
--   · Solo el último pago vigente de cada gasto (si hay uno posterior, primero se anula ese).
--   · Solo quien tiene acceso a Finanzas (propietario y socios).

alter table public.fixed_expense_payments
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by text;

create or replace function public.finanzas_anular_pago_gasto_fijo_v1(p_pago uuid, p_user_name text default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  p public.fixed_expense_payments%rowtype;
  e public.expenses%rowtype;
begin
  select * into p from public.fixed_expense_payments where id = p_pago for update;
  if not found then raise exception 'No se encontró el pago.'; end if;
  if not public.finanzas_can_access(p.business_id) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  if p.voided_at is not null then raise exception 'Este pago ya está anulado.'; end if;

  if exists (select 1 from public.fixed_expense_payments o
              where o.def_id = p.def_id and o.id <> p.id and o.voided_at is null
                and (o.paid_at > p.paid_at or (o.paid_at = p.paid_at and o.due_date > p.due_date))) then
    raise exception 'Hay un pago posterior de este gasto. Anulá primero el más reciente.';
  end if;

  if p.expense_id is not null then
    select * into e from public.expenses where id = p.expense_id for update;
    if found then
      if coalesce(e.funds_source, 'caja') = 'caja' and public._caja_dia_cerrado(e.business_id, e.branch_id, e.date) then
        raise exception 'La caja del % ya está cerrada. Reabrila para anular este pago.', to_char(e.date, 'DD/MM');
      end if;
    end if;
  end if;

  -- Primero se suelta el gasto del pago (por si la columna tiene clave foránea) y después se quita el gasto.
  update public.fixed_expense_payments
     set voided_at = now(), voided_by = nullif(btrim(coalesce(p_user_name, '')), ''), expense_id = null
   where id = p.id;
  if e.id is not null then
    delete from public.expenses where id = e.id;
  end if;

  -- El vencimiento vuelve al que tenía este pago (el gasto vuelve a quedar pendiente).
  if p.def_id is not null and p.due_date is not null then
    update public.fixed_expense_defs set next_due = p.due_date where id = p.def_id;
  end if;
end $$;
revoke all on function public.finanzas_anular_pago_gasto_fijo_v1(uuid, text) from public, anon;
grant execute on function public.finanzas_anular_pago_gasto_fijo_v1(uuid, text) to authenticated;

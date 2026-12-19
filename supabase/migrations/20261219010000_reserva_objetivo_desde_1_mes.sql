-- Finanzas → Objetivo de reserva: se puede elegir desde 1 mes (antes, 3). Sigue el tope de 12.
-- Pedido del dueño 19/12. Vale para todo negocio y sucursal.
alter table public.finance_settings drop constraint if exists finance_settings_reserve_target_months_check;
alter table public.finance_settings add constraint finance_settings_reserve_target_months_check
  check (reserve_target_months between 1 and 12);

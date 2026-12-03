-- ============================================================================
-- Cambio de precio de un servicio con turnos agendados
-- ============================================================================
-- appointments.service_cash_price: precio en efectivo que tenía el turno, para cobrarlo como se
--   reservó cuando se elige «Solo a los nuevos turnos» (el precio de lista ya estaba en service_price).
-- appointments.precio_historial: cambios de precio aplicados al turno («A todos los turnos»).
-- Columnas nuevas y vacías: no cambia ningún dato ni cobro existente.
-- Reversión: alter table public.appointments drop column service_cash_price, drop column precio_historial;
-- ============================================================================
begin;
set local lock_timeout = '5s';
alter table public.appointments
  add column if not exists service_cash_price numeric,
  add column if not exists precio_historial jsonb not null default '[]'::jsonb;
notify pgrst, 'reload schema';
commit;

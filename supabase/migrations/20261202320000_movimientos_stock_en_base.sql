-- ============================================================================
-- Movimientos de stock de Caja → Inventario guardados en la base (antes solo en cada navegador)
-- ============================================================================
-- - detalle: quién retiró, cómo se resolvió (pagado/adelanto/cortesía/ajuste), medio y precio.
-- - product_id deja de ser obligatorio: el historial viejo de cada navegador guardaba solo el nombre
--   (si el producto ya no existe, el movimiento se conserva igual).
-- No toca stock, cobros, adelantos, comisiones ni cajas. No cambia datos existentes.
-- Reversión: alter table public.stock_movements drop column detalle;
--            (product_id: volver a not null solo si no quedaron filas con null).
-- ============================================================================
begin;
set local lock_timeout = '5s';
alter table public.stock_movements add column if not exists detalle jsonb;
alter table public.stock_movements alter column product_id drop not null;
notify pgrst, 'reload schema';
commit;

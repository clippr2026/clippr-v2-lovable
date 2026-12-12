-- Permite créditos/deducciones en la cola de ajustes que no vienen de una venta (ej. corrección de un adelanto).
alter table public.commission_adjustment_queue alter column sale_id drop not null;

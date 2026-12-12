-- Ningún movimiento de stock puede quedar sin sucursal (el trigger la completa siempre; esto lo garantiza en la base).
-- Se aplica después de asociar los históricos. Reversión: alter table public.stock_movements alter column branch_id drop not null.
alter table public.stock_movements alter column branch_id set not null;

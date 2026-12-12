-- Movimientos de stock por sucursal.
-- Problema: stock_movements no guardaba la sucursal; cualquier integrante del negocio veía los movimientos de todas.
-- Cambios (sin tocar valores existentes ni reglas de negocio):
--  1) Columna branch_id (nullable) + índice.
--  2) Relleno SOLO de los movimientos cuyo producto existe en el catálogo (la sucursal del producto es dato cierto).
--     Los movimientos viejos sin producto asociado (product_id null) NO se asignan a ninguna sucursal: quedan en null,
--     visibles solo para quien puede ver todas las sucursales (propietario / admin general), hasta confirmar su dueño.
--  3) Trigger: todo movimiento nuevo con producto toma la sucursal del producto (cubre pantalla y funciones de servidor).
--  4) Política RESTRICTIVA por sucursal (se suma a las existentes, no las reemplaza), igual que el resto de las tablas.
-- Reversión: drop policy stock_movements_acceso_sucursal; drop trigger/función; drop column branch_id (los demás datos no cambian).

alter table public.stock_movements add column if not exists branch_id uuid references public.branches(id);
create index if not exists idx_stock_movements_branch on public.stock_movements (business_id, branch_id, created_at desc);

update public.stock_movements m
   set branch_id = pc.branch_id
  from public.price_catalog pc
 where pc.id = m.product_id and m.branch_id is null and pc.branch_id is not null;

create or replace function public._stock_mov_sucursal()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.branch_id is null and new.product_id is not null then
    select pc.branch_id into new.branch_id from public.price_catalog pc where pc.id = new.product_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_stock_mov_sucursal on public.stock_movements;
create trigger trg_stock_mov_sucursal before insert on public.stock_movements
  for each row execute function public._stock_mov_sucursal();

drop policy if exists stock_movements_acceso_sucursal on public.stock_movements;
create policy stock_movements_acceso_sucursal on public.stock_movements
  as restrictive for all to authenticated
  using (
    case when branch_id is null then public._puede_asignar_sucursales(business_id)
         else public.user_can_access_branch(business_id, branch_id) end
  )
  with check (public.user_can_access_branch(business_id, branch_id));

-- Movimientos de stock por sucursal.
-- Problema: stock_movements no guardaba la sucursal; cualquier integrante del negocio veía los movimientos de todas.
-- Cambios (sin tocar valores existentes ni reglas de negocio):
--  1) Columna branch_id (nullable) + índice.
--  2) Relleno SOLO de los movimientos cuyo producto existe en el catálogo (la sucursal del producto es dato cierto).
--     Los movimientos viejos sin producto asociado (product_id null) NO se asignan a ninguna sucursal: quedan en null,
--     visibles solo para quien puede ver todas las sucursales (propietario / admin general), hasta confirmar su dueño.
--  3) Trigger: todo movimiento nuevo toma la sucursal del producto; si no hay producto, la del cobro, la del profesional que lo registra o la principal (mismo criterio que el resto de las tablas). Nunca queda en null.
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
declare v_pago uuid;
begin
  if new.branch_id is not null then return new; end if;
  -- 1) La sucursal del producto (dato cierto).
  if new.product_id is not null then
    select pc.branch_id into new.branch_id from public.price_catalog pc where pc.id = new.product_id;
  end if;
  -- 2) La del cobro que lo originó, si lo hay.
  if new.branch_id is null and (new.detalle ->> 'payment_id') is not null then
    begin
      v_pago := (new.detalle ->> 'payment_id')::uuid;
      select p.branch_id into new.branch_id from public.payments p where p.id = v_pago;
    exception when others then null;
    end;
  end if;
  -- 3) La sucursal del profesional que lo registra.
  if new.branch_id is null and auth.uid() is not null then
    select e.branch_id into new.branch_id
      from public.profiles pr join public.employees e on e.id = pr.employee_id
     where pr.id = auth.uid() and pr.business_id = new.business_id;
  end if;
  -- 3b) La única sucursal asignada al integrante del equipo que lo registra (socio, encargado, recepcionista).
  if new.branch_id is null and auth.uid() is not null then
    select min(x.branch_id::text)::uuid into new.branch_id
      from public.team_members tm join public.team_member_branches x on x.team_member_id = tm.id
     where tm.business_id = new.business_id and tm.auth_user_id = auth.uid()
     having count(distinct x.branch_id) = 1;
  end if;
  -- 4) Igual que el resto de las tablas (_sucursal_por_defecto): la sucursal principal. Nunca queda en null.
  if new.branch_id is null then
    select b.id into new.branch_id from public.branches b
     where b.business_id = new.business_id and coalesce(b.is_active, true)
     order by b.is_principal desc nulls last, b.created_at limit 1;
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

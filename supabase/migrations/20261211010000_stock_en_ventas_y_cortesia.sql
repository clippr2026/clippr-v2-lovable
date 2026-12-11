-- ============================================================================
-- Stock en ventas de productos y bebidas de cortesía
-- ============================================================================
-- Al registrarse un cobro con productos de catálogo, se descuenta el stock y se anota un movimiento
-- (stock_movements, type 'venta'; detalle.kind = 'venta' o 'cortesia'). Si el cobro se anula o reembolsa,
-- se devuelve exactamente lo descontado (movimiento type 'ingreso', detalle.kind = 'devolucion').
-- - Solo cobros NUEVOS: no toca ventas ni stock anteriores.
-- - Excluye los cobros de "Retirar stock → Pagar ahora" (marca [[STOCK_WITHDRAWAL]]): ese flujo ya descuenta solo.
-- - Un producto cortesía viene en items con "cortesia": true y amount 0: descuenta stock, no suma ingreso.
-- - Solo productos con stock cargado (stock no nulo). Nunca deja el stock negativo.
-- - La devolución se apoya en los movimientos guardados: solo revierte lo que realmente se descontó, una sola vez.
-- Reversión: drop trigger trg_stock_en_venta on public.payments; drop trigger trg_stock_devolucion_anulado on public.payments;
--            drop function public.stock_en_venta(); drop function public.stock_devolucion_anulado();
--            (los movimientos ya guardados quedan como historial; el stock se corrige con Ajustar stock).
-- ============================================================================
begin;
set local lock_timeout = '5s';

create or replace function public.stock_en_venta()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  it jsonb; pid uuid; q int; antes int; despues int; cortesia boolean;
begin
  if coalesce(new.observations, '') like '%[[STOCK_WITHDRAWAL]]%' then return new; end if;
  if jsonb_typeof(new.items) <> 'array' then return new; end if;
  for it in select * from jsonb_array_elements(new.items) loop
    if coalesce((it ->> 'is_catalog')::boolean, false) is not true then continue; end if;
    begin pid := (it ->> 'id')::uuid; exception when others then continue; end;
    q := coalesce((it ->> 'qty')::numeric, 1)::int;
    if q <= 0 then continue; end if;
    cortesia := coalesce((it ->> 'cortesia')::boolean, false);
    select stock into antes from public.price_catalog
      where id = pid and business_id = new.business_id and stock is not null for update;
    if not found then continue; end if;
    despues := greatest(0, antes - q);
    update public.price_catalog set stock = despues where id = pid;
    insert into public.stock_movements (business_id, product_id, product_name, type, qty, stock_before, stock_after, user_email, note, detalle)
    values (new.business_id, pid, coalesce(it ->> 'name', 'Producto'), 'venta', antes - despues, antes, despues, null,
            case when cortesia then 'Cortesía' else 'Venta' end,
            jsonb_build_object('kind', case when cortesia then 'cortesia' else 'venta' end,
                               'payment_id', new.id, 'cantidad_pedida', q, 'cobrado_por', new.charged_by));
  end loop;
  return new;
end $$;

create or replace function public.stock_devolucion_anulado()
returns trigger language plpgsql security definer set search_path = public as $$
declare m record; antes int; despues int;
begin
  if new.status in ('anulado', 'reembolsado') and old.status is distinct from new.status then
    for m in
      select * from public.stock_movements s
      where s.business_id = new.business_id and s.detalle ->> 'payment_id' = new.id::text
        and s.detalle ->> 'kind' in ('venta', 'cortesia')
        and not exists (select 1 from public.stock_movements d
                        where d.detalle ->> 'payment_id' = new.id::text and d.detalle ->> 'kind' = 'devolucion'
                          and d.detalle ->> 'movimiento_origen' = s.id::text)
    loop
      select stock into antes from public.price_catalog where id = m.product_id and stock is not null for update;
      if not found then continue; end if;
      despues := antes + m.qty;
      update public.price_catalog set stock = despues where id = m.product_id;
      insert into public.stock_movements (business_id, product_id, product_name, type, qty, stock_before, stock_after, user_email, note, detalle)
      values (new.business_id, m.product_id, m.product_name, 'ingreso', m.qty, antes, despues, null, 'Devolución por anulación',
              jsonb_build_object('kind', 'devolucion', 'payment_id', new.id, 'movimiento_origen', m.id));
    end loop;
  end if;
  return new;
end $$;

drop trigger if exists trg_stock_en_venta on public.payments;
create trigger trg_stock_en_venta after insert on public.payments
  for each row execute function public.stock_en_venta();
drop trigger if exists trg_stock_devolucion_anulado on public.payments;
create trigger trg_stock_devolucion_anulado after update of status on public.payments
  for each row execute function public.stock_devolucion_anulado();

commit;

-- Vender sin stock suficiente: la app avisa y permite cobrar; el stock queda en negativo
-- (antes quedaba en 0 y el faltante no se registraba). Así el inventario muestra lo que falta
-- ajustar. Vale para todo negocio y sucursal. Único cambio: se quita el tope en 0.
CREATE OR REPLACE FUNCTION public.stock_en_venta()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    despues := antes - q;
    update public.price_catalog set stock = despues where id = pid;
    insert into public.stock_movements (business_id, product_id, product_name, type, qty, stock_before, stock_after, user_email, note, detalle)
    values (new.business_id, pid, coalesce(it ->> 'name', 'Producto'), 'venta', antes - despues, antes, despues, null,
            case when cortesia then 'Cortesía' else 'Venta' end,
            jsonb_build_object('kind', case when cortesia then 'cortesia' else 'venta' end,
                               'payment_id', new.id, 'cantidad_pedida', q, 'cobrado_por', new.charged_by));
  end loop;
  return new;
end $function$;

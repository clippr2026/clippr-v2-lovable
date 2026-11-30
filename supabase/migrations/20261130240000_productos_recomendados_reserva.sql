-- Vista pública de solo lectura: productos destacados en la reserva online.
-- Solo los marcados "Destacar en reservas", activos, sin borrar y con stock. No expone la cantidad.
begin;

create view public.public_booking_products as
select p.id,
       p.business_id,
       p.branch_id,
       p.name,
       p.price,
       coalesce(c.cfg ->> 'offer', 'none') as offer,
       coalesce(c.cfg ->> 'miniDesc', '') as description,
       p.sort_order
  from public.price_catalog p
  join public.businesses b on b.id = p.business_id
  join public.business_settings s on s.business_id = p.business_id
  cross join lateral (select s.schedule -> '_bookingProducts' -> 'config' -> (p.id::text) as cfg) c
 where coalesce(b.is_active, true)
   and p.deleted_at is null
   and coalesce(p.active, true)
   and p.duration_min is null
   and lower(coalesce(p.category, '')) not like '%servicio%'
   and coalesce(p.stock, 0) > 0
   and c.cfg ->> 'show' = 'true';

comment on view public.public_booking_products is 'Productos destacados disponibles para la reserva online (lectura pública).';

revoke all on public.public_booking_products from public, anon, authenticated;
grant select on public.public_booking_products to anon, authenticated;
grant select on public.public_booking_products to service_role;

notify pgrst, 'reload schema';
commit;

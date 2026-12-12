-- Comisiones de medios de pago (débito/crédito/QR) por sucursal: cada sucursal configura las suyas.
-- La tabla estaba vacía al aplicar esto (no hay porcentajes que migrar). Sin porcentaje = sin comisión.
alter table public.payment_method_fees add column if not exists branch_id uuid references public.branches(id) on delete cascade;
delete from public.payment_method_fees where branch_id is null and false; -- (nada que borrar: tabla vacía)
-- Si hubiera filas viejas, pasan a la sucursal principal para no perder nada.
update public.payment_method_fees f set branch_id = (
  select b.id from public.branches b where b.business_id = f.business_id order by coalesce(b.is_principal,false) desc, b.created_at limit 1
) where f.branch_id is null;
alter table public.payment_method_fees alter column branch_id set not null;
alter table public.payment_method_fees drop constraint if exists payment_method_fees_pkey;
alter table public.payment_method_fees add constraint payment_method_fees_pkey primary key (business_id, branch_id, method);

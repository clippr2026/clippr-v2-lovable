-- Operación independiente: asociar a Monserrat los 5 movimientos de stock históricos sin producto ni sucursal.
-- Autorizado por el dueño (12/12/2026). Evidencia: ver docs/auditoria-multisucursal-registro.md (todos anteriores a la
-- creación de Recoleta; artículos que solo existen en el catálogo de Monserrat; retirados por profesionales de Monserrat).
-- Solo cambia branch_id; no toca importes, cantidades, fechas, responsables ni adelantos.
-- Reversión: update public.stock_movements set branch_id = null where id in (<los 5 ids>) (y quitar el not null si ya se aplicó).
update public.stock_movements
   set branch_id = '478c04f8-65ed-4cbf-8ecf-4ebaf070880b'
 where branch_id is null and product_id is null
   and id in ('57dc7c52-6ad2-59a9-9571-596b46c00949','692cfa19-a89b-5a01-afaa-8c5e5e7b63a6',
              'c0b687af-a334-5867-97b1-bb56ab2ff494','6c71b211-626f-5f8f-8539-470c243a9d38',
              'b9abd0dd-f997-53d8-8a5d-423cad251447');

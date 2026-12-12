-- Gastos fijos pagados desde Fondos del negocio: solo en Finanzas, no en Caja.
--
-- Finanzas registra cada pago de gasto fijo como un gasto (expenses) para que cuente una vez en Finanzas e informes.
-- Si se paga desde "Fondos del negocio" el gasto queda con funds_source 'otros' y Caja lo mostraba entre sus egresos
-- y movimientos (y lo sumaba al total de gastos del cierre), aunque no salga de la caja del día.
-- Caja necesita saber cuáles son, pero los pagos de gastos fijos solo los leen propietarios y socios (detalle
-- confidencial). Esta función devuelve únicamente los ids de esos gastos, sin ningún detalle, a cualquier integrante
-- del negocio con acceso a la sucursal. No cambia datos ni tablas.
-- Reversión: drop function public.caja_gastos_de_fondos_v1(uuid, uuid, date, date);

create or replace function public.caja_gastos_de_fondos_v1(p_business uuid, p_branch uuid, p_desde date, p_hasta date)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select fp.expense_id
    from public.fixed_expense_payments fp
    join public.expenses e on e.id = fp.expense_id
   where fp.business_id = p_business
     and fp.origin = 'fondos'
     and e.date between p_desde and p_hasta
     and (p_branch is null or e.branch_id = p_branch)
     and (public.user_is_business_member(p_business)
          or exists (select 1 from public.profiles pr where pr.id = auth.uid() and pr.business_id = p_business))
     and public.user_can_access_branch(p_business, coalesce(p_branch, e.branch_id));
$$;

revoke all on function public.caja_gastos_de_fondos_v1(uuid, uuid, date, date) from public, anon;
grant execute on function public.caja_gastos_de_fondos_v1(uuid, uuid, date, date) to authenticated;

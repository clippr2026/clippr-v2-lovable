-- Comprobante (foto chica) al pagar un gasto recurrente en Finanzas.
--   · Bucket privado «comprobantes-finanzas»: carpeta = id del negocio; archivo = id del pago + .jpg.
--   · Solo quien tiene acceso a Finanzas de ese negocio (propietario y socios) puede subirlo, verlo o borrarlo.
--   · La app comprime la foto antes de subirla (≈ 50–100 KB); el bucket rechaza más de 1 MB o algo que no sea imagen.
--   · fixed_expense_payments.receipt_path guarda la ruta. No cambia montos, saldos ni el pago en sí.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes-finanzas', 'comprobantes-finanzas', false, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Carpeta = id del negocio; se valida el formato antes de convertir (las políticas se evalúan sobre todo storage.objects).
create or replace function public._finanzas_carpeta_negocio(p_carpeta text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select case when p_carpeta ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then coalesce(public.finanzas_can_access(p_carpeta::uuid), false)
              else false end
$$;
revoke all on function public._finanzas_carpeta_negocio(text) from public, anon;
grant execute on function public._finanzas_carpeta_negocio(text) to authenticated;

create policy "comprobantes_finanzas_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes-finanzas' and public._finanzas_carpeta_negocio((storage.foldername(name))[1]));
create policy "comprobantes_finanzas_select" on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes-finanzas' and public._finanzas_carpeta_negocio((storage.foldername(name))[1]));
create policy "comprobantes_finanzas_update" on storage.objects for update to authenticated
  using (bucket_id = 'comprobantes-finanzas' and public._finanzas_carpeta_negocio((storage.foldername(name))[1]))
  with check (bucket_id = 'comprobantes-finanzas' and public._finanzas_carpeta_negocio((storage.foldername(name))[1]));
create policy "comprobantes_finanzas_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'comprobantes-finanzas' and public._finanzas_carpeta_negocio((storage.foldername(name))[1]));

alter table public.fixed_expense_payments add column if not exists receipt_path text;

-- Une el comprobante subido con su pago. La ruta tiene que ser la del propio pago dentro de la carpeta de su negocio.
create or replace function public.finanzas_comprobante_gasto_fijo_v1(p_pago uuid, p_path text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_business uuid;
begin
  select business_id into v_business from public.fixed_expense_payments where id = p_pago;
  if v_business is null then raise exception 'No se encontró el pago.'; end if;
  if not public.finanzas_can_access(v_business) then raise exception 'No tenés acceso a Finanzas de este negocio.'; end if;
  if p_path is not null and p_path <> v_business::text || '/' || p_pago::text || '.jpg' then
    raise exception 'Ruta de comprobante inválida.';
  end if;
  update public.fixed_expense_payments set receipt_path = p_path where id = p_pago;
end $$;
revoke all on function public.finanzas_comprobante_gasto_fijo_v1(uuid, text) from public, anon;
grant execute on function public.finanzas_comprobante_gasto_fijo_v1(uuid, text) to authenticated;

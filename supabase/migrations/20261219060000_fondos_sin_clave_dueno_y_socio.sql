-- Usar fondos del negocio: si la autorización está activa, se pide la contraseña a todos menos al dueño y a los socios.
-- Dueño: titular del negocio o perfil propietario (_es_propietario_negocio). El uso queda registrado igual, sea quien sea.
-- Vale para todo negocio y sucursal. Para revertir: volver a crear usar_fondos_negocio_v1 sin la condición y borrar la otra.
create or replace function public.exento_clave_fondos_v1(p_business uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce(public._es_propietario_negocio(p_business), false)
      or exists (
        select 1 from public.profiles p
         where p.id = auth.uid() and p.business_id = p_business and p.role = 'socio'
           and not public.clippr_acceso_revocado(p_business)
      );
$function$;

revoke all on function public.exento_clave_fondos_v1(uuid) from public, anon;
grant execute on function public.exento_clave_fondos_v1(uuid) to authenticated;

create or replace function public.usar_fondos_negocio_v1(p_business_id uuid, p_password text, p_concept text, p_amount numeric, p_branch uuid default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_caller_business uuid;
  v_nombre text;
begin
  select a.business_id, a.nombre into v_caller_business, v_nombre from public._autorizacion_actor() a;
  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;
  if not public.exento_clave_fondos_v1(p_business_id) then
    perform public._verify_caja_authorization_password(p_business_id, 'fondos', p_password);
  end if;
  insert into public.autorizaciones_log (business_id, branch_id, kind, action_type, concept, amount, performed_by, performed_by_name)
  values (p_business_id, p_branch, 'uso_fondos', 'fondos', left(coalesce(nullif(trim(p_concept), ''), 'Pago con fondos del negocio'), 120), p_amount, auth.uid(), v_nombre);
end;
$function$;

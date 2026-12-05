-- Notas de asistencia en el cierre de caja («Se retiró antes», «No fichó salida», «Avisó que llegaba tarde»).
-- Una nota por persona y día, en su confirmación de asistencia. Solo la carga quien puede confirmar la asistencia.

alter table public.attendance_confirmations add column if not exists nota text;

create or replace function public.set_attendance_note(p_business_id uuid, p_employee_id uuid, p_date date, p_nota text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_business uuid;
  v_role text;
begin
  select p.business_id, p.role into v_business, v_role from public.profiles p where p.id = auth.uid();
  if v_business is null or v_business is distinct from p_business_id then
    raise exception 'No autorizado para cargar notas de asistencia en este negocio';
  end if;
  if v_role = 'profesional' then
    raise exception 'Un profesional no puede cargar notas de asistencia';
  end if;
  update public.attendance_confirmations
  set nota = nullif(left(trim(coalesce(p_nota, '')), 300), ''),
      updated_at = now()
  where business_id = p_business_id and employee_id = p_employee_id and date = p_date;
  if not found then
    raise exception 'Primero hay que confirmar la asistencia de ese día';
  end if;
end;
$function$;

revoke all on function public.set_attendance_note(uuid, uuid, date, text) from public, anon;
grant execute on function public.set_attendance_note(uuid, uuid, date, text) to authenticated;

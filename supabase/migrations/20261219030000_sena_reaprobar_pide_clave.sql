-- Volver a aprobar una seña que ya fue revertida pide la clave de autorización (la misma de anular) y un motivo.
-- Si ya se revirtió dos veces o más, solo el dueño del negocio puede volver a aprobarla.
-- Evita el ida y vuelta de aprobar/revertir sobre días ya cerrados. Vale para todo negocio y sucursal.
-- La primera aprobación de una seña no cambia (no pide clave).
drop function if exists public.review_deposit_v1(uuid, boolean, numeric, text);

create or replace function public.review_deposit_v1(
  p_deposit_id uuid,
  p_approve boolean,
  p_amount numeric default null,
  p_note text default null,
  p_password text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  d record;
  v_reversiones integer;
  v_rol text;
  v_clave text;
begin
  select * into d from public.appointment_deposits where id = p_deposit_id for update;
  if d.id is null then
    return jsonb_build_object('ok', false, 'error', 'Seña no encontrada');
  end if;
  if auth.uid() is null or not public.user_is_business_member(d.business_id) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'error', 'Sin permiso');
  end if;
  if d.status not in ('review', 'pending') then
    return jsonb_build_object('ok', false, 'code', 'bad_state', 'error', 'La seña no está pendiente de revisión');
  end if;

  if p_approve then
    select count(*) into v_reversiones
      from jsonb_array_elements(coalesce(d.events, '[]'::jsonb)) e
     where e ->> 'action' = 'approval_reverted';
    if v_reversiones > 0 then
      if v_reversiones >= 2 then
        select p.role into v_rol from public.profiles p where p.id = auth.uid();
        if v_rol is distinct from 'owner' then
          return jsonb_build_object('ok', false, 'code', 'owner_only',
            'error', 'Esta seña ya se revirtió ' || v_reversiones || ' veces: solo el dueño puede volver a aprobarla.');
        end if;
      end if;
      if p_password is null then
        return jsonb_build_object('ok', false, 'code', 'auth_required',
          'error', 'Esta seña ya fue revertida: volver a aprobarla pide la clave de autorización.');
      end if;
      if coalesce(trim(p_note), '') = '' then
        return jsonb_build_object('ok', false, 'code', 'reason_required', 'error', 'El motivo es obligatorio');
      end if;
      v_clave := public._caja_autorizacion_check_v1(d.business_id, 'void', p_password);
      if v_clave <> 'ok' then
        return jsonb_build_object('ok', false, 'code', 'auth_' || v_clave,
          'error', case v_clave
            when 'incorrecta' then 'Contraseña de autorización incorrecta'
            when 'bloqueada' then 'Demasiados intentos fallidos. Probá de nuevo en unos minutos.'
            else 'No hay contraseña de autorización configurada (Configuración → Seguridad).' end);
      end if;
    end if;

    update public.appointment_deposits
    set status = 'paid',
        paid_amount = coalesce(p_amount, amount),
        approved_by = auth.uid(), approved_at = now(),
        events = events || jsonb_build_object('at', now(), 'action', 'approved', 'by', auth.uid(), 'note', p_note,
                                              'reaprobacion', v_reversiones > 0)
    where id = d.id;
    return jsonb_build_object('ok', true, 'status', 'paid');
  end if;

  update public.appointment_deposits
  set status = 'rejected', decision_note = p_note,
      events = events || jsonb_build_object('at', now(), 'action', 'rejected', 'by', auth.uid(), 'note', p_note)
  where id = d.id;
  return jsonb_build_object('ok', true, 'status', 'rejected');
end;
$function$;

revoke all on function public.review_deposit_v1(uuid, boolean, numeric, text, text) from public, anon;
grant execute on function public.review_deposit_v1(uuid, boolean, numeric, text, text) to authenticated;

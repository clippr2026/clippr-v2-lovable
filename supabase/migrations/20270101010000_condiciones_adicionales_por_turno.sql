-- Condiciones adicionales de la reserva (las escribe cada negocio en Configuración › Señas).
-- Cada turno guarda al crearse las vigentes, junto con sus plazos: un cambio posterior no se aplica a los turnos ya
-- reservados, y los turnos que ya existen quedan sin condiciones adicionales. La página del turno las recibe dentro de
-- `limits` (get_public_booking_v2 ya suma todo booking_policy).
create or replace function public._turno_guardar_condiciones()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v jsonb;
  v_cond text;
begin
  if new.booking_policy is null then
    v := public._booking_limits(new.business_id, new.branch_id);
    new.booking_policy := jsonb_build_object('minCancel', v -> 'minCancel', 'minReschedule', v -> 'minReschedule');
    v_cond := nullif(btrim(public._senas_config(new.business_id, new.branch_id) ->> 'condiciones'), '');
    if v_cond is not null then
      new.booking_policy := new.booking_policy || jsonb_build_object('condiciones', v_cond);
    end if;
  end if;
  return new;
end;
$function$;

-- Funciones viejas que la app ya no llama (reemplazadas por versiones nuevas), pero que seguían habilitadas para
-- cualquiera (incluso sin iniciar sesión) y no tienen las validaciones actuales: horario por sucursal, sucursal del
-- profesional, promociones, permisos por rol. Se les quita el permiso de ejecución a los usuarios de la app; no se
-- borran ni se toca ningún dato. Vale para todos los negocios y sucursales, actuales y futuros.
--
-- Versión vigente de cada una (la que usa la app):
--   reservas online ............. create_public_booking_public_v6
--   ver/cancelar/reprogramar .... get_public_booking_v2 / cancel_public_booking_v2 / reschedule_public_booking_v2
--   comprobante de seña ......... submit_deposit_proof_v2
--   pago de liquidación ......... register_settlement_run_payment_batch
--
-- Reversión: GRANT EXECUTE ON FUNCTION <firma> TO anon, authenticated; (las firmas están abajo).

do $$
declare
  f text;
  firmas text[] := array[
    'public.create_public_booking(uuid, uuid, uuid, timestamptz, text, text, text, text)',
    'public.create_public_booking_v2(uuid, uuid[], uuid, timestamptz, text, text, text, date, text)',
    'public.create_public_booking_safe(uuid, uuid[], uuid, timestamptz, text, text, text, date, text)',
    'public.create_public_booking_public_v3(uuid, text, uuid, timestamptz, text, text, text, date, text, text, text)',
    'public.create_public_booking_public_v4(uuid, text, uuid, timestamptz, text, text, text, date, text, text, text, uuid)',
    'public.create_public_booking_public_v5(uuid, text, uuid, timestamptz, text, text, text, date, text, text, text, uuid)',
    'public.create_appointment_safe(uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, text)',
    'public.get_public_booking_v1(uuid)',
    'public.cancel_public_booking_v1(uuid)',
    'public.reschedule_public_booking_v1(uuid, timestamptz)',
    'public.submit_deposit_proof_public_v1(uuid, text, text, text)',
    'public.register_settlement_run_payment(uuid, numeric, text, text, uuid, text)'
  ];
begin
  foreach f in array firmas loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

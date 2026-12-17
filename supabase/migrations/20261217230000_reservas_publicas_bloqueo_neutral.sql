-- Reservas públicas de un negocio bloqueado (solo lectura o suspendido): la página sigue visible, pero se informa
-- desde el inicio «Reservas temporalmente no disponibles», sin mencionar el motivo. Durante la gracia se reserva normal.
-- El servidor también lo valida: toda escritura de la reserva pública (aunque quien reserva tenga sesión iniciada en
-- Clippr) recibe el mensaje neutro; el mensaje de suscripción vencida queda solo para el equipo del negocio.
-- Vale para todo negocio y sucursal.

create or replace function public.reservas_publicas_disponibles_v1(p_business uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from negocio_bloqueos b where b.business_id = p_business)
$$;
revoke all on function public.reservas_publicas_disponibles_v1(uuid) from public;
grant execute on function public.reservas_publicas_disponibles_v1(uuid) to anon, authenticated;

create or replace function public._rechazar_si_solo_lectura()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_business uuid; v_pila text; v_publico boolean;
begin
  -- Solo personas (app y página pública). Procesos internos sin sesión (recordatorios, tareas programadas) siguen.
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  v_business := case when tg_op = 'DELETE' then old.business_id else new.business_id end;
  if v_business is not null and exists (select 1 from negocio_bloqueos b where b.business_id = v_business) then
    get diagnostics v_pila = pg_context;
    v_publico := auth.role() = 'anon' or v_pila ~* 'public_booking';
    raise exception using
      errcode = 'P0001',
      message = case when v_publico
                     then 'Reservas temporalmente no disponibles.'
                     else 'Cuenta en solo lectura: la suscripción está vencida. Renovala desde Configuración → Mi suscripción para volver a operar.' end,
      hint = case when v_publico then 'reservas_no_disponibles' else 'cuenta_solo_lectura' end;
  end if;
  return coalesce(new, old);
end $$;

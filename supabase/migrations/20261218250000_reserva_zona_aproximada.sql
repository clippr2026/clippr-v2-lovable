-- Zona aproximada desde donde se hizo una reserva online (la da Vercel según la conexión).
-- Es una pista, no un dato exacto. Vale para todos los negocios y sucursales.
alter table public.appointments add column if not exists zona_reserva text;

-- La reserva pública la guarda justo después de crearse. Solo con el token de gestión de ese
-- turno, solo si todavía no tiene zona y solo en los primeros 15 minutos.
create or replace function public.reserva_zona_guardar_v1(p_appointment_id uuid, p_manage_token uuid, p_zona text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_zona text := left(nullif(btrim(regexp_replace(coalesce(p_zona, ''), '[[:cntrl:]]', '', 'g')), ''), 80);
begin
  if v_zona is null or p_appointment_id is null or p_manage_token is null then
    return;
  end if;
  update public.appointments
     set zona_reserva = v_zona
   where id = p_appointment_id
     and manage_token = p_manage_token
     and zona_reserva is null
     and created_at > now() - interval '15 minutes';
end;
$$;

revoke all on function public.reserva_zona_guardar_v1(uuid, uuid, text) from public;
grant execute on function public.reserva_zona_guardar_v1(uuid, uuid, text) to anon, authenticated;

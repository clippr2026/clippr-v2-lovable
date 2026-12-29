-- Desde dónde llegó cada reserva online: WhatsApp, Instagram, Facebook, TikTok, Google, anuncio, directo u otro sitio.
-- Vale para todos los negocios y sucursales. No toca turnos existentes: quedan sin dato (null).
-- Los turnos cargados a mano no lo necesitan: ya se distinguen por created_by_role (las reservas online son 'public').
-- Volver atrás: drop function public.reserva_canal_guardar_v1(uuid, uuid, text);
--               alter table public.appointments drop column canal_reserva;
alter table public.appointments add column if not exists canal_reserva text;

-- La reserva pública lo guarda justo después de crearse. Solo con el token de gestión de ese turno, solo si todavía
-- no lo tiene, solo en los primeros 15 minutos y solo valores conocidos.
create or replace function public.reserva_canal_guardar_v1(p_appointment_id uuid, p_manage_token uuid, p_canal text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if p_appointment_id is null or p_manage_token is null or p_canal is null
     or p_canal not in ('whatsapp', 'instagram', 'facebook', 'tiktok', 'google', 'anuncio', 'directo', 'otro') then
    return;
  end if;
  update public.appointments
     set canal_reserva = p_canal
   where id = p_appointment_id
     and manage_token = p_manage_token
     and canal_reserva is null
     and created_at > now() - interval '15 minutes';
end;
$$;

revoke all on function public.reserva_canal_guardar_v1(uuid, uuid, text) from public;
grant execute on function public.reserva_canal_guardar_v1(uuid, uuid, text) to anon, authenticated;

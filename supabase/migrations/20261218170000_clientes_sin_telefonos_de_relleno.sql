-- Clientes: no se aceptan teléfonos de relleno (todos los dígitos iguales como 1111111111, o escaleras como 12345678).
-- Vale para todo negocio y sucursal y para todas las formas de crear o editar un cliente (local, agenda, caja,
-- reserva online, fidelización): un trigger en clients rechaza el alta o el cambio de teléfono.
-- Las fichas que ya tienen un número así no se tocan; solo se rechaza si se cambia el teléfono por otro de relleno.
-- Misma regla que telefonoDeRelleno() en src/lib/contacto-valido.ts. Revertir: drop trigger + drop de las 2 funciones.
create or replace function public._telefono_de_relleno(p text)
returns boolean language sql immutable set search_path to 'public' as $f$
  select k <> '' and (k ~ '^(\d)\1+$'
         or (length(k) >= 8 and (position(k in '01234567890123456789') > 0 or position(k in '98765432109876543210') > 0)))
  from (select public._clave_telefono(p) k) x
$f$;

create or replace function public._clientes_telefono_real()
returns trigger language plpgsql set search_path to 'public' as $f$
begin
  if new.phone is not null and (tg_op = 'INSERT' or new.phone is distinct from old.phone)
     and public._telefono_de_relleno(new.phone) then
    raise exception 'Ingresá un teléfono real (no se aceptan números como 1111111111 o 12345678).' using errcode = 'P0001';
  end if;
  return new;
end $f$;

drop trigger if exists clientes_telefono_real on public.clients;
create trigger clientes_telefono_real before insert or update of phone on public.clients
  for each row execute function public._clientes_telefono_real();

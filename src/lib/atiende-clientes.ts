// «Atiende clientes»: una sola cuenta por persona, con su perfil profesional activable.
// Al apagarlo el perfil se desvincula y se oculta, pero queda atado a la cuenta (employees.user_id)
// para recuperarlo igual, con su historial, al volver a encenderlo.

type Persona = { auth_user_id?: string | null; employee_id?: string | null; email: string };
type Ficha = { id: string; user_id?: string | null; is_active?: boolean | null };

export const atiende = (persona: Persona, fichas: Ficha[]) => !!persona.employee_id && fichas.some((f) => f.id === persona.employee_id);

/** Perfil que la persona tenía antes de apagar el interruptor. */
export function perfilAnterior<T extends Ficha>(persona: Persona, fichas: T[], personas: Persona[]): T | null {
  if (!persona.auth_user_id) return null;
  return fichas.find((f) => f.user_id === persona.auth_user_id && !personas.some((p) => p.employee_id === f.id)) ?? null;
}

/** Un perfil apagado ya está representado por la tarjeta de su persona: no se lista aparte. */
export function esPerfilApagado(ficha: Ficha, personas: Persona[]): boolean {
  return (
    ficha.is_active === false &&
    !!ficha.user_id &&
    !personas.some((p) => p.employee_id === ficha.id) &&
    personas.some((p) => p.auth_user_id === ficha.user_id)
  );
}

/** Persona del equipo que ya usa ese correo. */
export function personaConCorreo<T extends Persona>(personas: T[], correo: string): T | null {
  const buscado = correo.trim().toLowerCase();
  return buscado ? (personas.find((p) => p.email.trim().toLowerCase() === buscado) ?? null) : null;
}

/** ¿Los clientes pueden reservar con este profesional? Tiene que trabajar en el negocio y aceptar reservas online. */
export const recibeReservas = (ficha: { is_active?: boolean | null; accepts_online_booking?: boolean | null }) =>
  ficha.is_active !== false && ficha.accepts_online_booking !== false;
